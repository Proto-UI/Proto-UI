/** Capability, private-publisher, dynamic control, and task validation for Component IR bodies. */
import {
  AUTHORING_ACCESSIBLE_ROLES,
  AUTHORING_ACCESSIBLE_STATE_SPECS,
} from '@proto.ui/core/internal';
import {
  CAPABILITY_REGISTRY,
  capabilityInputIssue,
  capabilityMetadataIssue,
  materialError,
  nativeControlIssue,
  overlayLayoutIssue,
  PREFERENCE_KEYS,
  presencePathIssue,
} from '../../capabilities.ts';
import {
  viewNodes,
  scrollFacts,
  walkStmts,
  type CapabilityUse,
  type ComponentBody,
  type Expr,
  type SourceSpan,
  type Stmt,
  type ViewNode,
} from '../../ir.ts';
import type { BodyFail } from './diagnostic.ts';
import { isObjectRecord, ownField, repeatCheck, requireRecords, type Raw } from './shape.ts';
import {
  someParameter,
  type BodyValidationContext,
  type UnitValidationContext,
} from './types-and-bindings.ts';

export interface PrivatePublisher {
  readonly kind: 'focus' | 'preferences' | 'scroll';
  readonly source: SourceSpan;
}

const isRole = (value: string): boolean =>
  (AUTHORING_ACCESSIBLE_ROLES as readonly string[]).includes(value);

export function validateBodyCapabilities(
  unit: UnitValidationContext,
  ctx: BodyValidationContext
): {
  privatePublishers: Map<string, PrivatePublisher>;
  nodes: ViewNode[];
} {
  const { families, hasRole, dtOf, isText } = unit;
  const { body, fail, fns, states, claimedFams, pureRef, actionRef } = ctx;
  const seenCaps = new Set<string>();
  const privatePublishers = new Map<string, PrivatePublisher>();
  for (const cap of body.capabilities) {
    const shapeFail: (detail: string) => never = (detail) => fail('ir-shape', cap.source, detail);
    const spec = Object.hasOwn(CAPABILITY_REGISTRY, cap.kind)
      ? CAPABILITY_REGISTRY[cap.kind]
      : shapeFail(`Unknown capability ${cap.kind}.`);
    if (spec.singleton && seenCaps.has(cap.kind)) shapeFail(`Duplicate ${cap.kind} capability.`);
    seenCaps.add(cap.kind);
    if (cap.mode !== undefined && (!spec.modes || !spec.modes.includes(cap.mode)))
      shapeFail(`Invalid ${cap.kind} mode ${cap.mode}.`);
    if (
      spec.modeInput &&
      (cap.mode === undefined) !== cap.inputs.some((input) => input.name === 'mode')
    )
      shapeFail(`${cap.kind} requires either a mode or a mode input.`);
    if (cap.callback !== undefined && !spec.callbackKey)
      shapeFail(`${cap.kind} does not declare a callback.`);
    const metadataIssue = capabilityMetadataIssue(cap);
    if (metadataIssue) shapeFail(metadataIssue);
    if (cap.kind === 'accessible') {
      const checkText = (value: unknown, what: string) => {
        if (typeof value === 'string' && value) return;
        if (!isObjectRecord(value) || typeof value.fn !== 'string')
          shapeFail(`Invalid accessible ${what}.`);
        pureRef(value.fn, cap.source, 'text');
      };
      const checkPart = (part: Raw, what: string) => {
        if (!hasRole(part.family, part.role))
          shapeFail(`Accessible ${what} requires a declared family and role.`);
        checkText(part.key, 'part key');
      };
      if (cap.meta?.parts !== undefined) {
        for (const [entry] of requireRecords(cap.meta as Raw, 'parts', cap.source))
          checkPart(entry, 'part metadata');
      }
      if (cap.meta?.relationGroups !== undefined) {
        const used = new Set((cap.meta.relations ?? []).map((entry) => entry.key));
        for (const [entry] of requireRecords(cap.meta as Raw, 'relationGroups', cap.source)) {
          if (
            Object.keys(entry).some(
              (key) => !['key', 'family', 'role', 'keys', 'includeSelf'].includes(key)
            )
          )
            shapeFail('Invalid accessible ordered relation fields.');
          if (entry.key !== 'labelledBy' && entry.key !== 'describedBy' && entry.key !== 'controls')
            shapeFail('Invalid list-valued accessible relation key.');
          if (
            entry.includeSelf !== undefined &&
            (entry.includeSelf !== true ||
              entry.key !== 'labelledBy' ||
              !body.capabilities.some(
                (c) => c.kind === 'anatomy' && c.meta?.family === entry.family
              ))
          )
            shapeFail('An ordered label group may append its claimed source.');
          if (used.has(entry.key)) shapeFail('An ordered part relation owns its complete group.');
          used.add(entry.key);
          if (!hasRole(entry.family, entry.role))
            shapeFail('Accessible ordered relation requires a declared family and role.');
          if (
            !isObjectRecord(entry.keys) ||
            typeof entry.keys.fn !== 'string' ||
            Object.keys(entry.keys).length !== 1
          )
            shapeFail('Accessible ordered relation requires a text-list reader.');
          const fn = pureRef(entry.keys.fn, cap.source);
          if (dtOf(fn.binding.type)?.kind !== 'text-list')
            shapeFail('Accessible ordered relation requires a text-list reader.');
        }
      }
      if (cap.meta?.relations !== undefined) {
        for (const [entry] of requireRecords(cap.meta as Raw, 'relations', cap.source)) {
          if (typeof entry.key !== 'string' || !entry.key)
            shapeFail('Invalid accessible relation key.');
          if (entry.mode !== undefined && entry.mode !== 'replace' && entry.mode !== 'append')
            shapeFail('Invalid accessible relation mode.');
          if (isObjectRecord(entry.target) && entry.target.kind === 'part')
            checkPart(entry.target, 'relation part target');
          else checkText(entry.target, 'relation target');
        }
      }
    }
    if (
      cap.kind === 'presence' &&
      cap.policies?.until === 'motion' &&
      !body.capabilities.some((other) => other.kind === 'motion')
    )
      shapeFail("presence until 'motion' requires def.view.motion.");
    if (cap.kind === 'presence') {
      if (
        cap.policies?.content === 'retain' &&
        (body.view.kind !== 'element' ||
          !body.capabilities.some((other) => other.kind === 'overlay'))
      )
        shapeFail("presence content 'retain' requires an element-rooted overlay.");
      const given = new Set(cap.inputs.map(({ name }) => name));
      const issue = presencePathIssue(cap.meta?.path, given);
      if (issue) shapeFail(issue);
    }
    if (cap.policies)
      for (const [k, v] of Object.entries(cap.policies)) {
        if (!spec.policies?.[k]?.includes?.(v)) shapeFail(`Invalid ${cap.kind} policy ${k}=${v}.`);
      }
    if (cap.kind === 'overlay') {
      const issue = overlayLayoutIssue(cap);
      if (issue) shapeFail(issue);
    }
    if (cap.kind === 'overlay' && cap.meta?.regions !== undefined) {
      const reg: unknown = cap.meta.regions;
      if (
        !isObjectRecord(reg) ||
        !families.has(reg.family as string) ||
        (!hasRole(reg.family, reg.trigger) &&
          (reg.trigger !== undefined ||
            !body.capabilities.some((c) => c.kind === 'positioning' && c.meta?.targetAlignment))) ||
        (reg.anchor !== undefined && !hasRole(reg.family, reg.anchor))
      )
        shapeFail('Invalid overlay region declaration.');
    }
    if (cap.kind === 'contextMenuInput') {
      const regions = cap.meta?.regions;
      if (!regions || !families.has(regions.family) || !hasRole(regions.family, regions.inputRole))
        shapeFail('Invalid contextMenuInput region declaration.');
      if (!cap.callback) shapeFail('contextMenuInput requires onIntent callback.');
      const claim = body.capabilities.find(
        (c): c is CapabilityUse<'anatomy'> =>
          c.kind === 'anatomy' && c.meta?.family === regions!.family
      );
      if (!claim || claim.meta?.role !== regions!.inputRole)
        shapeFail('contextMenuInput requires the component to claim its input role.');
      if (cap.callback) {
        const action = actionRef(cap.callback, cap.source);
        const intent = dtOf(action.params[0]?.type);
        const fields = intent?.kind === 'record' ? intent.fields : undefined;
        const origin = fields?.find((field) => field.name === 'origin');
        const point = fields?.filter((field) => field.name === 'x' || field.name === 'y');
        if (
          action.params.length !== 1 ||
          action.binding.type !== 'bool' ||
          !fields ||
          fields.length !== 3 ||
          !origin ||
          !(isText(origin.type) || dtOf(origin.type)?.kind === 'text-literal') ||
          point?.length !== 2 ||
          point.some((field) => field.type !== 'number')
        )
          fail('type-mismatch', cap.source, 'Invalid contextMenuInput callback type.');
      }
    }
    if (cap.kind === 'positioning' && cap.meta?.targetAlignment !== undefined) {
      const family = body.capabilities.find((c) => c.kind === 'overlay')?.meta?.regions?.family;
      if (
        !family ||
        !body.capabilities.some((c) => c.kind === 'anatomy' && c.meta?.family === family)
      )
        shapeFail('targetAlignment requires a claimed overlay family.');
      const report = actionRef(cap.meta.targetAlignment, cap.source);
      const status = dtOf(report.params[0]?.type);
      if (
        report.params.length &&
        (report.params.length !== 1 ||
          status?.kind !== 'tagged' ||
          status.discriminant !== 'status' ||
          status.cases.length !== 3 ||
          !['applied', 'pending-target', 'unavailable'].every((tag) => {
            const arm = status.cases.find((c) => c.tag === tag);
            const payload = arm && dtOf(arm.payload);
            return (
              payload?.kind === 'record' &&
              (tag === 'applied'
                ? !payload.fields.length
                : payload.fields.length === 1 &&
                  payload.fields[0]?.name === 'reason' &&
                  payload.fields[0].type === 'text')
            );
          }))
      )
        fail('type-mismatch', cap.source, 'Expected TargetAlignmentStatus.');
    }
    if (cap.kind === 'scroll') {
      const chrome = cap.meta?.chrome;
      if (cap.mode === 'both') {
        if (cap.inputs.length || body.capabilities.some((c) => c.kind === 'window'))
          shapeFail('A scroll anchor and a window require one axis.');
        if (chrome) {
          const track = families
            .get(chrome.family)
            ?.roles.find((r) => r.name === chrome.scrollbarRole);
          if (
            !track?.states.some((s) => s.name === chrome.orientationExpose && s.type === 'text') ||
            !hasRole(chrome.family, chrome.thumbRole) ||
            !body.capabilities.some(
              (c) => c.kind === 'anatomy' && c.meta?.family === chrome.family
            ) ||
            !body.consumes.some((entry) => entry.key === chrome.scope)
          )
            shapeFail(
              'Scroll chrome requires a consumed scope, a claimed family and valid roles and orientation field.'
            );
        }
        if (
          cap.meta?.publish === undefined &&
          !body.domains?.some((domain) => domain.kind === 'scroll')
        )
          shapeFail('Missing scroll domain.');
      } else if (chrome) shapeFail('A scroll chrome binding requires mode both.');
      else if (cap.mode === undefined && body.capabilities.some((c) => c.kind === 'window'))
        shapeFail('A window requires a scroll axis that stays.');
      if (cap.meta?.follow && (cap.meta.follow !== 'end' || !cap.mode || cap.mode === 'both'))
        shapeFail('A surface that follows its end requires one axis that stays.');
      if (cap.meta?.followFacts === 'detailed') {
        if (cap.meta.follow !== 'end' || (cap.mode !== 'horizontal' && cap.mode !== 'vertical'))
          shapeFail('Detailed follow facts require a single fixed following axis.');
        if (
          cap.meta.publish === undefined &&
          !body.domains?.some((domain) => domain.kind === 'scroll')
        )
          shapeFail('Detailed follow facts require the complete scroll domain or publisher.');
      }
      if (cap.meta?.publish !== undefined) {
        const pub = actionRef(cap.meta.publish, cap.source);
        const facts = scrollFacts(cap);
        if (
          pub.params.length !== facts.length ||
          pub.params.some((p, i) => p.type !== facts[i]![1])
        )
          fail('type-mismatch', cap.source, 'The scroll publisher requires one complete snapshot.');
        privatePublishers.set(cap.meta.publish, { kind: 'scroll', source: cap.source });
      }
    }
    if (cap.kind === 'axis' && cap.meta?.regions !== undefined) {
      const { regions } = cap.meta;
      if (!families.has(regions.family)) shapeFail('Axis regions require a declared family.');
      for (const name of [
        'inputRole',
        'geometryRole',
        'travelRole',
        'originRole',
        'deltaBasisRole',
      ] as const)
        if (regions[name] !== undefined && !hasRole(regions.family, regions[name]))
          shapeFail(`Axis ${name} must name a declared role of its family.`);
    }
    const materialWhy =
      cap.kind === 'material-rule'
        ? materialError('candidate', cap.meta?.candidate)
        : cap.kind === 'material'
          ? materialError('slot', cap.meta?.material)
          : undefined;
    if (materialWhy)
      shapeFail(
        `${cap.kind === 'material' ? 'Material slot' : 'Material rule candidate'} is not portable: ${materialWhy}.`
      );
    if ((cap.kind === 'boundary' || cap.kind === 'axis') && !cap.callback)
      shapeFail(`${cap.kind === 'axis' ? 'Axis' : 'Boundary'} capability requires callback.`);
    if (cap.callback) {
      const observing = cap.kind === 'boundary' && cap.meta?.observation === 'focus.move';
      const action = actionRef(cap.callback, cap.source, observing);
      if (observing) {
        if (cap.inputs.length) shapeFail('Focus observation excludes dismissal inputs.');
        if (action.binding.type !== 'unit')
          fail('type-mismatch', cap.source, 'Focus observation requires a void action.');
      }
    }
    const seenIn = new Set<string>();
    for (const inp of cap.inputs) {
      if (!Object.hasOwn(spec.inputs, inp.name))
        fail('type-mismatch', inp.source, `Unknown ${cap.kind} input ${inp.name}.`);
      if (seenIn.has(inp.name))
        fail('ir-shape', inp.source, `Duplicate ${cap.kind} input ${inp.name}.`);
      seenIn.add(inp.name);
      const fn = pureRef(inp.fn, inp.source);
      const want = spec.inputs[inp.name]!;
      const type = fn.binding.type;
      const list = dtOf(type);
      if (inp.name === 'when' && type !== 'bool')
        fail('type-mismatch', cap.source, 'Rule predicate must return bool.');
      if (
        !(want === 'optional-text'
          ? list?.kind === 'presence' && list.value === 'text'
          : want === 'bool-or-text'
            ? type === 'bool' || isText(type)
            : want === 'text-list'
              ? list?.kind === 'text-list'
              : type === want || (want === 'text' && isText(type)))
      )
        fail('type-mismatch', inp.source, `Capability input ${inp.name} requires ${want}.`);
    }
    if (cap.kind === 'axis' && seenIn.has('contactBasis') && cap.policies?.contactBasis)
      shapeFail('Axis cannot declare both static and dynamic contactBasis.');
    const inputIssue = capabilityInputIssue(cap.kind, seenIn);
    if (inputIssue) shapeFail(inputIssue);
    if (
      (cap.kind === 'file-picker' || cap.kind === 'text-control') &&
      cap.meta?.reset?.trim() === ''
    )
      shapeFail(`Invalid ${cap.kind} reset command.`);
    if (cap.kind === 'text-control' && cap.meta?.select?.trim() === '')
      shapeFail('Invalid text-control selection command.');
    /** A field of the record the callback takes; none when it takes no record. */
    const callbackField = (name: string) => {
      const type = fns.get(cap.callback!)?.params[0]?.type;
      return type && unit.recordFields.get(type)?.get(name);
    };
    if (
      cap.kind === 'file-picker' &&
      cap.callback &&
      dtOf(callbackField('names'))?.kind !== 'text-list'
    )
      fail('type-mismatch', cap.source, 'Invalid file-picker callback type.');
    if (cap.kind === 'text-control') {
      if (
        cap.mode === 'single' &&
        cap.inputs.some((inp) => inp.name === 'rows' || inp.name === 'cols' || inp.name === 'wrap')
      ) {
        shapeFail('text-control rows, cols, and wrap require multiline mode.');
      }
      const selection = callbackField('selection');
      const type = dtOf(selection);
      if (selection && !(type?.kind === 'tagged' && type.cases.some((c) => c.tag === 'none')))
        fail('type-mismatch', cap.source, 'Invalid text-control callback type.');
    }
    if (
      cap.kind === 'image-view' &&
      cap.callback &&
      fns.get(cap.callback)?.params[0]?.type !== 'text'
    ) {
      fail('type-mismatch', cap.source, 'Invalid image-view callback type.');
    }
    if (cap.kind === 'control-label' && cap.meta?.pair !== undefined) {
      const pair = cap.meta.pair;
      if (
        Object.keys(pair).length !== 3 ||
        !['family', 'labelRole', 'targetRole'].every((key) => Object.hasOwn(pair, key)) ||
        pair.labelRole === pair.targetRole ||
        !hasRole(pair.family, pair.labelRole) ||
        !hasRole(pair.family, pair.targetRole) ||
        (cap.meta.kind === 'label') === (cap.callback !== undefined) ||
        !body.capabilities.some(
          (c) =>
            c.kind === 'anatomy' &&
            c.meta?.family === pair.family &&
            c.meta.role === (cap.meta?.kind === 'label' ? pair.labelRole : pair.targetRole)
        )
      )
        shapeFail('Invalid control label anatomy pair.');
    }
    if (cap.kind === 'anatomy') {
      const famId = cap.meta?.family,
        fam = famId ? families.get(famId) : undefined,
        roleSpec = fam?.roles.find((r) => r.name === cap.meta?.role);
      if (!fam || !roleSpec) shapeFail('Anatomy capability requires valid family and role.');
      if (claimedFams.has(famId!)) shapeFail(`Duplicate anatomy claim for ${famId}.`);
      claimedFams.add(famId!);
      for (const st of roleSpec.states) {
        const p = body.projections.find((x) => x.name === st.name);
        if (!p || fns.get(p.fn)?.binding.type !== st.type)
          shapeFail(`Missing role state ${st.name}.`);
      }
      for (const act of roleSpec.actions) {
        const a = body.actions.find((x) => x.name === act.name),
          b = a && fns.get(a.fn);
        if (
          !b ||
          (act.result !== undefined && (b.phase !== 'action' || b.binding.type !== act.result)) ||
          b.params.length !== act.params.length ||
          someParameter(b, (type, i) => type !== act.params[i])
        )
          shapeFail(`Missing role action ${act.name}.`);
      }
      if (
        roleSpec.focusSelf &&
        !body.capabilities.some((c) => c.kind === 'focus' && c.meta?.command === 'focusSelf')
      ) {
        shapeFail('Role requires focusSelf capability.');
      }
      if (Array.isArray(cap.meta?.subscriptions)) {
        for (const sub of cap.meta.subscriptions as {
          role?: unknown;
          fn?: unknown;
          source?: SourceSpan;
        }[]) {
          if (!isObjectRecord(sub)) fail('ir-shape', cap.source, 'Invalid anatomy subscription.');
          const subFn = typeof sub.fn === 'string' ? fns.get(sub.fn) : undefined;
          const p0 = dtOf(subFn?.params[0]?.type);
          if (
            !subFn ||
            subFn.phase !== 'action' ||
            subFn.params.length > 1 ||
            typeof sub.role !== 'string' ||
            !fam.roles.some((r) => r.name === sub.role) ||
            (subFn.params.length === 1 &&
              (p0?.kind !== 'parts' || p0.family !== famId || p0.role !== sub.role))
          ) {
            fail('ir-shape', sub.source ?? cap.source, 'Invalid anatomy subscription.');
          }
        }
      }
    }
    if (cap.kind === 'focus' && cap.meta?.publish !== undefined) {
      const pub = actionRef(cap.meta.publish, cap.source);
      if (pub.params.length !== 2)
        fail('wrong-arity', cap.source, 'Focus publisher expects 2 params.');
      if (someParameter(pub, (type) => type !== 'bool'))
        fail('type-mismatch', cap.source, 'Focus publisher params must be bool.');
      const targets = pub.body
        .filter((s): s is Extract<Stmt, { target: string }> => s.kind === 'set')
        .map((s) => s.target);
      if (targets.some((t) => !states.has(t)))
        fail('unknown-binding', cap.source, 'Focus publisher writes unknown state.');
      if (targets.length === 2 && targets[0] === targets[1])
        fail('illegal-effect', cap.source, 'Focus publisher must write distinct states.');
      privatePublishers.set(cap.meta.publish, { kind: 'focus', source: cap.source });
    }
    if (cap.kind === 'preferences' && cap.meta?.publish !== undefined) {
      const pub = actionRef(cap.meta.publish, cap.source);
      const items = ownField(cap.meta, 'items');
      if (!Array.isArray(items) || !items.length)
        shapeFail('Preferences publisher requires declared preference keys.');
      const isRepeatedKey = repeatCheck();
      for (let i = 0; i < items.length; i++) {
        const item = ownField(items, i);
        const key = isObjectRecord(item) ? ownField(item, 'key') : undefined;
        if (typeof key !== 'string') shapeFail('Invalid preference entry.');
        if (!PREFERENCE_KEYS.includes(key as (typeof PREFERENCE_KEYS)[number]))
          shapeFail(`Unknown preference ${key}.`);
        if (isRepeatedKey(key)) shapeFail(`Duplicate preference ${key}.`);
      }
      if (pub.params.length !== items.length)
        fail('wrong-arity', cap.source, 'Preferences publisher params must match declared keys.');
      if (someParameter(pub, (type) => type !== 'text'))
        fail('type-mismatch', cap.source, 'Preferences publisher params must be text.');
      privatePublishers.set(cap.meta.publish, { kind: 'preferences', source: cap.source });
    }
    if (cap.kind === 'window') {
      if (!body.capabilities.some((c) => c.kind === 'scroll'))
        shapeFail('Window capability requires scroll.');
      if (
        body.view.kind === 'element' &&
        body.view.children.length === 1 &&
        body.view.children[0]!.kind === 'slot'
      ) {
        shapeFail('Window capability does not allow slot children.');
      }
    }
  }
  for (const [id, publisher] of privatePublishers) {
    if (
      body.actions.some((action) => action.fn === id) ||
      body.capabilities.some(
        (capability) =>
          capability.callback === id ||
          (capability.kind === 'positioning' && capability.meta?.targetAlignment === id)
      ) ||
      body.connections?.some((connection) => connection.fn === id)
    ) {
      fail(
        'illegal-effect',
        publisher.source,
        `${publisher.kind} publisher is a private host entry.`,
        [id]
      );
    }
  }
  const firstPres = body.capabilities.find(
    (c) => CAPABILITY_REGISTRY[c.kind]?.category === 'presentation'
  );
  if (firstPres && body.view.kind === 'slot')
    fail('ir-shape', firstPres.source, 'Presentation capability requires element root.');
  const nodes = [...viewNodes(body.view)];
  const controlIssue = nativeControlIssue(body.capabilities, body.view, nodes);
  if (controlIssue) fail('ir-shape', body.view.source, controlIssue);
  return { privatePublishers, nodes };
}

export function validatePrivatePublisherCalls(
  body: ComponentBody,
  privatePublishers: ReadonlyMap<string, PrivatePublisher>,
  fail: BodyFail
): void {
  if (!privatePublishers.size) return;
  for (const behavior of body.behaviors) {
    walkStmts(behavior.body, (stmt) => {
      if (
        stmt.kind !== 'call' ||
        (stmt.effect === 'cap' && !(stmt.cap === 'anatomy' && stmt.op === 'request'))
      )
        return;
      const publisher = privatePublishers.get(stmt.fn);
      if (publisher) {
        fail(
          'illegal-effect',
          stmt.source,
          `${publisher.kind} publisher is a private host entry.`,
          [stmt.fn]
        );
      }
    });
  }
}

export function validatePostBehaviorCapabilities(
  ctx: BodyValidationContext,
  choiceKeys: (id: string) => ReadonlySet<string> | undefined
): void {
  const { body, fail, fns, controlledProps, behaviorRef } = ctx;
  // A single dependency does not prove that a selector returns that prop unchanged.
  const projectedValue = (id: string): Expr | undefined => {
    let fn = fns.get(id);
    while (fn && !fn.params.length && fn.body.length === 1) {
      const stmt = fn.body[0]!;
      const value = stmt.kind === 'return' ? stmt.value : undefined;
      if (value?.kind === 'derived') fn = fns.get(value.id);
      else if (value?.kind === 'call' && !value.args.length) fn = fns.get(value.fn);
      else return value;
    }
    return undefined;
  };
  for (const cap of body.capabilities) {
    if (cap.kind === 'accessible') {
      if (cap.meta?.role !== undefined && !isRole(cap.meta.role)) {
        fail('ir-shape', cap.source, `Invalid accessible role ${JSON.stringify(cap.meta.role)}.`);
      }
      if (
        cap.inputs.some((inp) => inp.name === 'hidden') &&
        cap.inputs.some((inp) => inp.name === 'treeHidden')
      ) {
        fail(
          'ir-shape',
          cap.source,
          'Accessible capability cannot declare both state("hidden") and tree({ hidden }).'
        );
      }
      for (const inp of cap.inputs) {
        if (inp.name === 'role') {
          if (cap.meta?.role !== undefined) {
            fail(
              'ir-shape',
              inp.source,
              'Accessible capability cannot declare both static and dynamic role.'
            );
          }
          for (const value of choiceKeys(inp.fn) ?? [])
            if (value !== '' && !isRole(value))
              fail(
                'type-mismatch',
                inp.source,
                `Accessible role received invalid value ${JSON.stringify(value)}.`
              );
          continue;
        }
        if (!Object.hasOwn(AUTHORING_ACCESSIBLE_STATE_SPECS, inp.name)) continue;
        const spec =
          AUTHORING_ACCESSIBLE_STATE_SPECS[
            inp.name as keyof typeof AUTHORING_ACCESSIBLE_STATE_SPECS
          ];
        if (spec.kind !== 'enum' && spec.kind !== 'bool-or-enum') continue;
        if (fns.get(inp.fn)!.binding.type === 'bool') continue;
        for (const value of choiceKeys(inp.fn) ?? [])
          if (
            !(inp.name === 'orientation' && value === '') &&
            !(spec.values as readonly string[]).includes(value)
          )
            fail(
              'type-mismatch',
              inp.source,
              `Accessible state ${inp.name} received invalid enum value ${JSON.stringify(value)}.`
            );
      }
    }
    if (cap.kind === 'control-label') {
      if (cap.inputs.length > 0 && cap.meta?.kind !== 'label') {
        fail('ir-shape', cap.source, 'Control label inputs require kind=label.');
      }
      for (const key of ['naming', 'activation'] as const)
        if (cap.inputs.some((inp) => inp.name === key) && cap.meta?.[key] !== undefined)
          fail(
            'ir-shape',
            cap.source,
            `Control label cannot declare both static and dynamic ${key}.`
          );
    }
    if (CAPABILITY_REGISTRY[cap.kind]?.category !== 'native') continue;
    for (const inp of cap.inputs) {
      const value = projectedValue(inp.fn);
      if (value?.kind === 'prop') controlledProps.add(value.id);
    }
  }
  for (const prop of body.props) {
    if (prop.controlMode === 'dynamic' && !controlledProps.has(prop.id)) {
      fail(
        'ir-shape',
        prop.source,
        `Dynamic prop ${prop.name} must be bound by expose.controlled.`
      );
    }
  }
  for (const task of body.tasks) {
    if (!['latest', 'parallel', 'serial'].includes(task.policy))
      fail('ir-shape', task.source, `Invalid task policy ${task.policy}.`);
    behaviorRef(task.fn, task.source, 'task');
  }
}
