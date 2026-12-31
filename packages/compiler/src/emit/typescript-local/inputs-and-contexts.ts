/** Input, signal, context consumption, and anatomy participant initialization for local bodies. */
import ts from 'typescript';
import { capabilityOf, inputShape, type Binding, type CapabilityUse } from '../../ir.ts';
import {
  call,
  factory as f,
  identifier as id,
  literalNode,
  member,
  property,
  textType,
} from '../typescript-ast.ts';
import { canonicalCapturedBindings } from '../../shared-functions.ts';
import { lowerEquality } from '../typescript-data.ts';
import { tsBlock as block, tsVariable as variable } from '../typescript-flow.ts';
import { inputSelector, lowerInputRead } from '../typescript-input.ts';
import {
  arrow,
  exprStmt,
  TRAIT_PROP_TYPES,
  type BodyAnatomyClaim,
  type Environment,
  type FieldEntry,
  type LowerBodyContext,
  type TraitProp,
} from './types.ts';

export function initInputsAndContexts(ctx: LowerBodyContext): void {
  const {
    ir,
    info,
    publicName,
    projectionName,
    localName,
    host,
    names,
    imports,
    data,
    contextKeys,
    trustedHostTypes,
    publicOwner,
    hasOwnerLease,
    typeOf,
    support,
    readValue,
    grouped,
    dynamic,
    fixed,
    admitsInputs,
    prevInput,
    published,
    observedReads,
  } = ctx;

  const select = (binding: Binding) => {
    const props = dynamic.get(binding.id);
    return published && props
      ? {
          inputs: published,
          value: inputSelector(props, (a, b) => lowerEquality(data, binding.type, a, b, true)),
          previous: observedReads.has(binding.id),
        }
      : undefined;
  };

  ctx.fields = new Map<string, FieldEntry>(
    ir.fields.map((field) => {
      const key = field.binding.id;
      return [
        key,
        {
          field,
          storage: host.storage(
            names.take(field.binding.name),
            typeOf(field.binding.type),
            info.writtenFields.has(key) && !grouped.has(key),
            field.binding.name,
            select(field.binding)
          ),
        },
      ] as const;
    })
  );

  const inputs: ts.Statement[] = [];
  const inputReads = new Map<string, ts.Expression>();
  const controlledNames = new Map<string, string>();
  const inputPlaces = new Map<string, ts.Expression>();
  for (const input of ir.props) {
    const { inner, presence, domain } = inputShape(ir, input);
    if (input.controlMode) controlledNames.set(input.id, input.name);
    const shared = input.options && ctx.sharedFunctions?.get(input.options);
    const choices = shared && id(imports.add(shared.specifier, shared.exportName));
    const type = choices
      ? f.createIndexedAccessTypeNode(
          f.createTypeQueryNode(choices),
          f.createKeywordTypeNode(ts.SyntaxKind.NumberKeyword)
        )
      : input.options
        ? f.createUnionTypeNode(input.options.map(textType))
        : typeOf(inner);
    const raw = host.input({
      name: input.name,
      domain,
      type,
      optional: presence || input.default !== undefined,
      ...(input.empty === 'fallback' ? { fallback: true } : {}),
      ...(input.default
        ? {
            defaultValue: literalNode(input.default),
            defaultFactory:
              input.default.kind === 'tokens' ||
              input.default.kind === 'texts' ||
              input.default.kind === 'numbers',
          }
        : {}),
    });
    const name = names.take(input.name);
    const value = lowerInputRead(
      ir,
      input,
      raw,
      f.createStringLiteral(
        `${host.inputAbsence === 'own-property' ? publicName : localName}.${input.name}`
      ),
      support,
      trustedHostTypes,
      host.inputAbsence,
      input.empty === 'fallback'
        ? (host.hasFallbackInput?.(input.name) ?? host.hasOwnInput?.(input.name))
        : host.hasOwnInput?.(input.name),
      readValue,
      prevInput,
      choices
    );
    inputs.push(variable(name, value));
    inputReads.set(input.id, value);
    inputPlaces.set(input.id, id(name));
  }

  const hasTrigger = ir.capabilities.some((cap) => cap.kind === 'trigger');
  const triggerParentKey = hasTrigger ? '__puiTriggerParent' : undefined;
  if (triggerParentKey) {
    const raw = host.input({
      name: 'puiTriggerParent',
      type: f.createTypeReferenceNode(
        imports.add('@proto.ui/compiler/support/traits', 'TriggerRoute', 'TriggerRoute', true)
      ),
      optional: true,
    });
    const name = names.take('puiTriggerParent');
    inputs.push(variable(name, raw));
    inputReads.set(triggerParentKey, raw);
    inputPlaces.set(triggerParentKey, id(name));
  }

  const reservedProps = new Map<string, ts.Expression>();
  for (const name of info.reservedProps) {
    if (name === 'className') {
      host.input({
        name,
        type: f.createKeywordTypeNode(ts.SyntaxKind.StringKeyword),
        optional: true,
      });
      continue;
    }
    if (name !== 'preferenceSource' || !Object.hasOwn(TRAIT_PROP_TYPES, name)) continue;
    const [module, symbol] = TRAIT_PROP_TYPES[name as TraitProp];
    const type = f.createTypeReferenceNode(
      imports.add(`@proto.ui/compiler/support/${module}`, symbol, symbol, true)
    );
    reservedProps.set(name, host.input({ name, type, optional: true }));
  }

  const material = capabilityOf(ir.capabilities, 'material');
  const materialRules = ir.capabilities.filter(
    (cap): cap is CapabilityUse<'material-rule'> => cap.kind === 'material-rule'
  );
  const preferenceSourceRaw = reservedProps.get('preferenceSource');
  let materialProviderRaw: ts.Expression | undefined;
  if (material) {
    materialProviderRaw = host.input({
      name: 'materialProvider',
      type: f.createTypeReferenceNode(
        imports.add(
          '@proto.ui/compiler/support/material',
          'MaterialHostProvider',
          'MaterialHostProvider',
          true
        )
      ),
      optional: true,
    });
  }
  const hasReservedInputs = reservedProps.size > 0 || materialProviderRaw !== undefined;
  const liveHostInputs = Boolean(
    publicOwner && host.inputAbsence === 'defined-value' && ir.props.length
  );
  const renderInputs = names.take('$renderInputs');
  const models = new Map(
    ir.controlled?.map(({ signal, prop }) => [signal, controlledNames.get(prop)!])
  );
  const signals = new Map<string, (value: () => ts.Expression) => ts.Expression>();
  const current = names.take('$inputs');
  const listeners: ts.PropertyAssignment[] = [];
  for (const { id: target, name, type, legacyCopy } of ir.signals) {
    const payload = (value: () => ts.Expression) =>
      legacyCopy ? call(id('structuredClone'), [value()]) : value();
    const unit = type === 'unit';
    const callback = host.signal(
      { name, type: typeOf(type), unit, model: models.get(target) },
      publicName
    );
    if (!callback) continue;
    if (typeof callback === 'function') {
      signals.set(target, (value) => callback(unit ? [] : [payload(value)]));
      continue;
    }
    if (!publicOwner) {
      inputs.push(exprStmt(callback));
      continue;
    }
    let key = names.take(`$signal_${name}`);
    while (ir.props.some((p) => p.name === key)) key = names.take(`$signal_${name}`);
    signals.set(target, (value) =>
      f.createCallChain(
        member(id(current), key),
        f.createToken(ts.SyntaxKind.QuestionDotToken),
        undefined,
        unit ? [] : [payload(value)]
      )
    );
    listeners.push(property(key, callback));
  }
  const readsListener = listeners.length > 0;
  const styleProjection = () =>
    host.styleProjection(
      f.createTypeReferenceNode(projectionName),
      `${publicName}.styleProjection`
    );
  if (fixed.length && ir.projections.length)
    listeners.push(property('styleProjection', styleProjection()));

  const contexts = ir.consumes.map((item) => item.binding);
  const bindings: readonly Binding[] = [
    ...ir.props,
    ...ir.fields.map((field) => field.binding),
    ...contexts,
  ];
  const captured = (fn: string) =>
    ctx.sharedFunctions?.has(fn)
      ? canonicalCapturedBindings(ir.types, bindings, info.behaviors.get(fn)!.reads)
      : bindings.filter((binding) => info.behaviors.get(fn)!.reads.has(binding.id));
  const live: Environment = new Map([
    ...inputPlaces,
    ...[...ctx.fields].map(([key, field]) => [key, field.storage.live] as const),
  ]);
  const rendered: Environment = new Map([
    ...inputPlaces,
    ...[...ctx.fields].map(([key, field]) => [key, field.storage.rendered] as const),
  ]);

  const contextReads: ts.Statement[] = [],
    sources: ts.PropertyAssignment[] = [],
    observedValues: ts.PropertyAssignment[] = [];
  // An observed Context value joins the input record its observers compare.
  const observedContexts = new Map<string, string>();
  const watching = publicOwner?.observe ? observedValues : [];
  const logicalContexts: Environment = new Map();
  const acceptedContexts = new Map<string, (inputs: ts.Expression) => ts.Expression>();
  for (const context of ir.consumes) {
    const key = contextKeys.get(context.key),
      keyInfo = ir.keys.find((item) => item.binding.id === context.key);
    if (!key || !keyInfo)
      throw new TypeError(`Unknown Context key ${context.key} for ${context.binding.id}.`);
    let name = names.take(context.optional ? '$ctx' : `context_${context.binding.name}`);
    while (ir.props.some((p) => p.name === name)) name = names.take(name);
    const read = host.contextRead(
        key,
        typeOf(context.optional ? keyInfo.binding.type : context.binding.type),
        keyInfo.debugName,
        `${publicName}.${context.binding.name}`,
        Boolean(context.optional)
      ),
      reference = id(name);
    contextReads.push(variable(name, read.initialize));
    let value: ts.Expression, display: string | undefined;
    if (read.rendered) {
      display = names.take(`${name}Value`);
      contextReads.push(variable(display, read.rendered(reference)));
      value = id(display);
    } else value = read.value(reference);
    if (publicOwner && hasOwnerLease) sources.push(property(name, reference));
    if (observedReads.has(context.binding.id)) {
      let key = display ?? names.take(`${name}Value`);
      while (ir.props.some((p) => p.name === key)) key = names.take(key);
      observedContexts.set(context.binding.id, key);
      observedValues.push(property(key, value));
    }
    const accepted = (inputs: ts.Expression) => read.value(member(inputs, name));
    acceptedContexts.set(context.binding.id, accepted);
    // Logical reads stay live: an owner reads its accepted record, anything else the source.
    logicalContexts.set(
      context.binding.id,
      publicOwner ? accepted(id(current)) : read.value(reference)
    );
    live.set(context.binding.id, value);
    rendered.set(context.binding.id, value);
  }

  const inputObject = (values: ReadonlyMap<string, ts.Expression>) =>
    f.createObjectLiteralExpression(
      [
        ...ir.props.map((input) => property(input.name, values.get(input.id)!)),
        ...(triggerParentKey ? [property('puiTriggerParent', values.get(triggerParentKey)!)] : []),
        ...[...reservedProps].map(([name, value]) => property(name, value)),
        ...(materialProviderRaw ? [property('materialProvider', materialProviderRaw)] : []),
        ...listeners,
        ...(admitsInputs && published ? [] : sources),
      ],
      true
    );
  const ownerInputs = (places: Environment) =>
    ir.props.length || hasReservedInputs || listeners.length || sources.length || triggerParentKey
      ? inputObject(places)
      : id('undefined');

  ctx.inputs = inputs;
  ctx.inputReads = inputReads;
  ctx.controlledNames = controlledNames;
  ctx.inputPlaces = inputPlaces;
  ctx.hasTrigger = hasTrigger;
  ctx.triggerParentKey = triggerParentKey;
  ctx.reservedProps = reservedProps;
  ctx.material = material;
  ctx.materialRules = materialRules;
  ctx.preferenceSourceRaw = preferenceSourceRaw;
  ctx.materialProviderRaw = materialProviderRaw;
  ctx.hasReservedInputs = hasReservedInputs;
  ctx.liveHostInputs = liveHostInputs;
  ctx.renderInputs = renderInputs;
  ctx.signals = signals;
  ctx.current = current;
  ctx.listeners = listeners;
  ctx.readsListener = readsListener;
  ctx.styleProjection = styleProjection;
  ctx.contexts = contexts;
  ctx.bindings = bindings;
  ctx.captured = captured;
  ctx.live = live;
  ctx.rendered = rendered;
  ctx.contextReads = contextReads;
  ctx.sources = sources;
  ctx.observedValues = observedValues;
  ctx.observedContexts = observedContexts;
  ctx.watching = watching;
  ctx.logicalContexts = logicalContexts;
  ctx.acceptedContexts = acceptedContexts;
  ctx.ownerInputs = ownerInputs;
}

export function initAnatomySetup(ctx: LowerBodyContext): void {
  const { ir, info, host, names, anatomyFamilies, anatomySupport } = ctx;
  const claims: BodyAnatomyClaim[] = ir.capabilities.flatMap((cap) => {
    if (cap.kind !== 'anatomy' || cap.meta?.role === undefined) return [];
    const family = anatomyFamilies.get(cap.meta.family)!;
    const role = cap.meta.role;
    const roleSpec = family.family.roles.find((entry) => entry.name === role)!;
    return [
      {
        family,
        role,
        roleSpec,
        partName: names.take(`$${family.slot}`),
        subs: cap.meta.subscriptions ?? [],
      },
    ];
  });
  const bodyParts = new Map<string, ts.Expression>(
    claims.map((claim) => [claim.family.family.id, id(claim.partName)])
  );
  /** Reads the connected elements that hold one role of a family this body has joined. */
  const surfacesOf = (family: string, role: string) => {
    const domain = member(bodyParts.get(family)!, 'domain');
    return arrow(
      block([
        f.createReturnStatement(
          f.createConditionalExpression(
            domain,
            undefined,
            call(member(domain, 'surfacesOf'), [f.createStringLiteral(role)]),
            undefined,
            f.createArrayLiteralExpression([])
          )
        ),
      ])
    );
  };
  const fnParts = (fnId: string) => {
    const ops = info.behaviors.get(fnId)?.capOps;
    return ops ? claims.filter((claim) => ops.has(`anatomy:${claim.family.family.id}`)) : [];
  };
  const anatomySetup: ts.Statement[] = [];
  for (const claim of claims) {
    anatomySetup.push(
      host.stable(
        claim.partName,
        f.createNewExpression(
          anatomySupport('PartParticipant'),
          [f.createTypeReferenceNode(claim.family.table), textType(claim.role)],
          [
            f.createStringLiteral(claim.role),
            claim.role === 'root' ? f.createTrue() : f.createFalse(),
            ...(claim.role === 'root' && ir.provides.length
              ? [
                  f.createArrayLiteralExpression(
                    ir.provides.map(({ key }) => ctx.contextKeys.get(key)!)
                  ),
                ]
              : []),
          ]
        )
      )
    );
    if (claim.role !== 'root') {
      if (!host.anatomy) throw new TypeError('Expected an admitted native anatomy host.');
      anatomySetup.push(
        ...host.anatomy.bind(claim.family.channel, id(claim.partName), `$inj_${claim.family.slot}`)
      );
    }
  }
  ctx.claims = claims;
  ctx.bodyParts = bodyParts;
  ctx.surfacesOf = surfacesOf;
  ctx.fnParts = fnParts;
  ctx.anatomySetup = anatomySetup;
}
