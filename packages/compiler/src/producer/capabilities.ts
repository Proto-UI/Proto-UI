/**
 * Capability lowering, hook installation, and trait lowering (focus, accessible, control-label, trigger, focusScope).
 */
import ts from 'typescript';
import {
  AUTHORING_ACCESSIBLE_ROLES,
  AUTHORING_ACCESSIBLE_STATE_KEYS,
  AUTHORING_ACCESSIBLE_STATE_SPECS,
  AUTHORING_TRAIT_EXPORTS,
  type AuthoringAccessibleStateKey,
} from '@proto.ui/core/internal';
import { CAPABILITY_REGISTRY, capabilityInputIssue } from '../capabilities.ts';
import { DIAGNOSTIC_CODES } from '../diagnostic-catalog.ts';
import type * as IR from '../ir.ts';
import {
  ACCESSIBLE_STATE_READS,
  FOCUS_SCOPE_VIEW_METHODS,
  OVERLAY_VIEW_METHODS,
  TRAIT_CAPS,
  fail,
  init,
  pick,
  reads,
  rejectSource,
  type CapabilityEntry,
  type CompBuilder,
  type HandleValue,
  type ProducerHost,
} from './context.ts';

function viewHandleSetupOnly(kind: 'overlay' | 'focusScope') {
  return (op: string) => (site: ts.CallExpression) =>
    rejectSource(
      DIAGNOSTIC_CODES.capabilityInput,
      `${kind}-setup`,
      site,
      `${kind}.${op} is not supported during setup; use it from an action or event handler.`
    );
}

/** The public handle of an overlay declaration. */
export function overlayViewHandle(host: ProducerHost, cap: IR.CapabilityUse<'overlay'>): unknown {
  const setupOnly = viewHandleSetupOnly('overlay');
  const methods = host.run.obj(
    Object.fromEntries(
      OVERLAY_VIEW_METHODS.map((name) => [name, host.authFn(`overlay.${name}`, setupOnly(name))])
    )
  );
  return host.handle({ kind: 'overlay-view', cap }, methods);
}

/** The public handle of a focus scope declaration. */
export function focusScopeViewHandle(
  host: ProducerHost,
  cap: IR.CapabilityUse<'focusScope'>
): unknown {
  const setupOnly = viewHandleSetupOnly('focusScope');
  const methods = host.run.obj(
    Object.fromEntries(
      FOCUS_SCOPE_VIEW_METHODS.map((name) => [
        name,
        host.authFn(`focusScope.${name}`, setupOnly(name)),
      ])
    )
  );
  return host.handle({ kind: 'focus-scope-view', cap }, methods);
}

export function lowerCap<K extends IR.CapabilityKind>(
  host: ProducerHost,
  comp: CompBuilder,
  kind: K,
  callNode: ts.Node,
  o?: unknown,
  meta?: IR.CapabilityUse<K>['meta'],
  more: readonly CapabilityEntry[] = []
): IR.CapabilityUse<K> {
  const spec = CAPABILITY_REGISTRY[kind],
    inputs: IR.CapabilityProp[] = [],
    policies: Record<string, string> = {};
  let callback: string | undefined, mode: string | undefined;
  const modeKey = spec.modeOption ?? 'mode';
  const focusOutside = kind === 'boundary' && pick(o, 'onFocusOutside') !== undefined;
  const callbackKey = focusOutside ? 'onFocusOutside' : spec.callbackKey;
  const allowed = focusOutside
    ? ['onFocusOutside']
    : [
        ...Object.keys(spec.inputs),
        ...Object.keys(spec.policies ?? {}),
        ...(spec.modes ? [modeKey] : []),
        ...(spec.callbackKey ? [spec.callbackKey] : []),
        ...(spec.sourceOptions ?? []),
      ];
  const entries = host
    .setupOptions(o, allowed, callNode, kind)
    .map(([name, v]): CapabilityEntry => [name, v, host.at(o, name, callNode)]);
  for (const [name, v, entry] of [...entries, ...more]) {
    const at = init(entry);
    if (v === undefined) continue;
    if (spec.modes && name === modeKey) {
      const handle = spec.modeInput && host.asHandle(v);
      if (handle && handle.kind !== 'value') {
        if (!host.valuesIn(handle, spec.modeInput!))
          rejectSource(
            DIAGNOSTIC_CODES.capabilityMode,
            'capability-mode',
            at,
            `A ${kind} mode handle must read only ${spec.modeInput!.join(' or ')}.`
          );
        inputs.push({
          name,
          fn: host.readOf(comp, `${kind}_${name}`, handle, 'text', at),
          source: host.spanOf(entry),
        });
        continue;
      }
      if (typeof v !== 'string' || !spec.modes.includes(v))
        rejectSource(
          DIAGNOSTIC_CODES.capabilityMode,
          'capability-mode',
          at,
          `Unknown ${kind} mode ${String(v)}.`
        );
      mode = v;
    } else if (spec.policies && Object.hasOwn(spec.policies, name)) {
      const handle = host.asHandle(v);
      if (handle.kind !== 'value') {
        if (!host.valuesIn(handle, spec.policies[name]!))
          rejectSource(
            DIAGNOSTIC_CODES.capabilityPolicy,
            'capability-policy',
            at,
            `A ${kind} ${name} handle must read only ${spec.policies[name]!.join(' | ')}.`
          );
        inputs.push({
          name,
          fn: host.readOf(comp, `${kind}_${name}`, handle, 'text', at),
          source: host.spanOf(entry),
        });
      } else {
        if (typeof v !== 'string' || !spec.policies[name]!.includes(v))
          rejectSource(
            DIAGNOSTIC_CODES.capabilityPolicy,
            'capability-policy',
            at,
            `Unknown ${kind} ${name} policy ${String(v)}.`
          );
        policies[name] = v;
      }
    } else if (name === callbackKey) {
      const handle = host.asHandle(v);
      if (handle.kind !== 'action')
        rejectSource(
          DIAGNOSTIC_CODES.capabilityCallback,
          'capability-callback',
          at,
          `${kind}.${name} requires an action handle.`
        );
      callback = handle.id;
    } else if (Object.hasOwn(spec.inputs, name)) {
      const k = spec.inputs[name]!;
      const handle = host.asHandle(v);
      // A string reader is always present. Keep one representation for all targets.
      if (k === 'optional-text' && reads(handle) && handle.type === 'text') {
        const source = host.spanOf(at);
        const type = host.internPresence('text', source);
        const hint = `${kind}_${name}`;
        const id = comp.nextId(hint);
        const payload = { kind: handle.kind, id: handle.id };
        comp.behaviors.push({
          binding: { id, name: hint, type, source },
          phase: 'pure',
          params: [],
          dependencies: [handle.id],
          body: [
            { kind: 'return', value: { kind: 'tagged', type, tag: 'present', payload }, source },
          ],
        });
        inputs.push({ name, fn: id, source: host.spanOf(entry) });
        continue;
      }
      inputs.push({
        name,
        fn: host.readOf(
          comp,
          `${kind}_${name}`,
          handle,
          k === 'text-list'
            ? host.internTextList(host.spanOf(callNode))
            : k === 'optional-text' || k === 'bool-or-text'
              ? 'text'
              : k,
          at
        ),
        source: host.spanOf(entry),
      });
    }
  }
  const inputIssue = capabilityInputIssue(kind, new Set(inputs.map((input) => input.name)));
  if (inputIssue)
    rejectSource(DIAGNOSTIC_CODES.capabilityInput, 'capability-input', callNode, inputIssue);
  // The casts only restate `kind`: TypeScript cannot relate the per-kind union to a generic key.
  const use = {
    kind,
    source: host.spanOf(callNode),
    inputs,
    ...(callback ? { callback } : {}),
    ...(mode ? { mode } : {}),
    ...(Object.keys(policies).length ? { policies } : {}),
    ...(focusOutside ? { meta: { observation: 'focus.move' } } : meta ? { meta } : {}),
  } as IR.CapabilityUse;
  comp.capabilities.push(use);
  return use as IR.CapabilityUse<K>;
}

export function installHook(
  host: ProducerHost,
  caller: object,
  decl: unknown,
  hsite: ts.CallExpression,
  site: ts.CallExpression
): unknown {
  const comp = host.cur ?? fail('producer/hook', site, 'A hook runs outside setup.'),
    hName = host.declName(pick(decl, 'name'), host.at(decl, 'name', hsite), 'Hook');
  const hooks = (comp.hooks ??= new Map()),
    previous = hooks.get(hName),
    setup = pick(decl, 'setup');
  if (previous && previous.caller !== caller)
    fail(
      'producer/hook-name-collision',
      site,
      `Distinct hook declarations use the public name ${JSON.stringify(hName)} in this component. The compiler does not support the legacy name-first-wins rule. Reuse the same hook value or give the declarations distinct names.`
    );
  if (previous?.installed) return previous.result;
  if (previous)
    fail(
      'producer/hook',
      site,
      `Hook ${hName} is called again before its first install completes.`
    );
  if (typeof setup !== 'function')
    fail(
      'producer/setup',
      host.at(decl, 'setup', hsite),
      'Setup is not a function the compiler can read.'
    );
  const installation: { caller: object; installed: boolean; result?: unknown } = {
    caller,
    installed: false,
  };
  hooks.set(hName, installation);
  host.hookDepth++;
  try {
    const r = Reflect.apply(setup, undefined, [comp.def]);
    installation.result = r;
    installation.installed = true;
    return r;
  } finally {
    host.hookDepth--;
    if (!installation.installed) hooks.delete(hName);
  }
}

function badTrait(at: ts.Node, message: string): never {
  return rejectSource(DIAGNOSTIC_CODES.traitArgument, 'trait-argument', at, message);
}

interface TraitHelpers {
  readonly host: ProducerHost;
  readonly comp: CompBuilder;
  readonly add: (
    key: string,
    hint: string,
    h: HandleValue,
    type: IR.ValueType,
    at: ts.Node,
    source?: ts.Node
  ) => number;
  readonly m: (
    n: string,
    count: number,
    f: (s: ts.CallExpression, ...x: unknown[]) => void
  ) => (...a: unknown[]) => unknown;
  readonly input: (v: unknown, expected: 'bool' | 'text', at: ts.Node, what: string) => HandleValue;
  readonly textInput: (
    v: unknown,
    hint: string,
    at: ts.Node,
    what: string
  ) => string | { fn: string };
  readonly action: (v: unknown, at: ts.Node) => string;
}

function traitFocus(
  ctx: TraitHelpers,
  cap: IR.CapabilityUse<'focus'>,
  site: ts.CallExpression
): object {
  const { host, comp, add, m, input } = ctx;
  let domain = comp.domains.find(
    (decl): decl is Extract<IR.DomainDeclaration, { kind: 'focus' }> => decl.kind === 'focus'
  );
  if (!domain) {
    const source = host.spanOf(site);
    const flag = (name: string): IR.Binding => ({
      id: comp.nextId(`st_${name}`),
      name,
      type: 'bool',
      source,
    });
    domain = {
      kind: 'focus',
      focused: flag('focused'),
      focusVisible: flag('focusVisible'),
      source,
    };
    comp.domains.push(domain);
  }
  const st = (binding: IR.Binding) =>
    host.handle({ kind: 'state', id: binding.id, type: binding.type });
  return host.run.obj({
    focused: st(domain.focused),
    focusVisible: st(domain.focusVisible),
    focusSelf: host.handle({ kind: 'focus-cmd', cap }),
    blurSelf: host.handle({ kind: 'blur-cmd', cap }),
    configure: m('configure', 1, (s, o) => {
      host.setupOptions(
        o,
        ['disabled', 'participates', 'scopeEntry'],
        s.arguments[0] ?? s,
        'focus.configure',
        false
      );
      const at = init(host.at(o, 'disabled', s));
      const disabled = input(pick(o, 'disabled'), 'bool', at, 'focus.configure.disabled');
      add('disabled', 'focus_disabled', disabled, 'bool', at);
      const participates = pick(o, 'participates');
      if (participates !== undefined) {
        const source = init(host.at(o, 'participates', s));
        add(
          'participates',
          'focus_participates',
          input(participates, 'bool', source, 'focus.configure.participates'),
          'bool',
          source
        );
      }
      const scopeEntry = pick(o, 'scopeEntry');
      if (scopeEntry !== undefined && typeof scopeEntry !== 'boolean')
        badTrait(
          init(host.at(o, 'scopeEntry', s)),
          'focus.configure.scopeEntry requires a constant boolean.'
        );
      if (scopeEntry) (cap.meta ??= {}).scopeEntry = true;
    }),
    roving: m('roving', 1, (s, o) => {
      host.setupOptions(o, ['selected', 'active'], s.arguments[0] ?? s, 'focus.roving', false);
      let declared = false;
      for (const name of ['selected', 'active'] as const) {
        const value = pick(o, name);
        if (value === undefined) continue;
        declared = true;
        const at = init(host.at(o, name, s));
        const status = input(value, 'bool', at, `focus.roving.${name}`);
        add(name, `focus_roving_${name}`, status, 'bool', at);
      }
      if (!declared) badTrait(s.arguments[0] ?? s, 'focus.roving requires selected or active.');
    }),
  });
}

function traitAccessible(ctx: TraitHelpers, cap: IR.CapabilityUse<'accessible'>): object {
  const { host, comp, add, m, input, textInput, action } = ctx;
  const ins = cap.inputs as IR.CapabilityProp[];
  return host.run.obj({
    id: m('id', 1, (s, x) => {
      const at = s.arguments[0] ?? s;
      if (cap.meta?.id !== undefined || ins.some((entry) => entry.name === 'id'))
        badTrait(at, 'Duplicate accessible.id declaration.');
      const h = input(x, 'text', at, 'accessible.id');
      if (h.kind === 'value') {
        (cap.meta ??= {}).id = h.value as string;
        return;
      }
      add('id', 'acc_id', h, 'text', at, s);
    }),
    role: m('role', 1, (s, r) => {
      const at = s.arguments[0] ?? s;
      if (cap.meta?.role !== undefined || ins.some((entry) => entry.name === 'role'))
        badTrait(at, 'Duplicate accessible.role declaration.');
      if (typeof r === 'string') {
        if (!(AUTHORING_ACCESSIBLE_ROLES as readonly string[]).includes(r))
          badTrait(at, `accessible.role requires a valid WAI-ARIA role: ${JSON.stringify(r)}.`);
        (cap.meta ??= {}).role = r;
        return;
      }
      const h = host.asHandle(r);
      if (!reads(h))
        badTrait(at, 'accessible.role requires a valid WAI-ARIA role or bounded role read handle.');
      if (!host.valuesIn(h, ['', ...AUTHORING_ACCESSIBLE_ROLES]))
        badTrait(at, 'accessible.role requires a bounded WAI-ARIA role read handle.');
      add('role', 'acc_role', h, 'text', at, s);
    }),
    nameFromContent: m('nameFromContent', 0, () => {
      (cap.meta ??= {}).nameFromContent = true;
    }),
    name: m('name', 1, (s, x) => {
      const at = s.arguments[0] ?? s;
      add('name', 'acc_name', input(x, 'text', at, 'accessible.name'), 'text', at, s);
    }),
    part: m('part', 2, (s, familyValue, declaration) => {
      const family = host.familyOf(familyValue, s.arguments[0] ?? s);
      const sourceClaim = comp.capabilities.find(
        (candidate): candidate is IR.CapabilityUse<'anatomy'> =>
          candidate.kind === 'anatomy' && candidate.meta?.family === family.id
      );
      const role = sourceClaim?.meta?.role;
      if (!role)
        rejectSource(
          DIAGNOSTIC_CODES.a11yPart,
          'a11y-part',
          s.arguments[0] ?? s,
          'accessible.part requires an anatomy claim in the same family.'
        );
      const keyAt = host.at(declaration, 'key', s);
      const key = textInput(pick(declaration, 'key'), 'acc_part_key', keyAt, 'accessible.part.key');
      cap.meta = {
        ...cap.meta,
        parts: [...(cap.meta?.parts ?? []), { family: family.id, role, key }],
      };
    }),
    relation: m('relation', 2, (s, relationKey, spec) => {
      const badRelation: (at: ts.Node, message: string) => never = (at, message) =>
        rejectSource(DIAGNOSTIC_CODES.a11yRelation, 'a11y-relation', at, message);
      if (typeof relationKey !== 'string')
        badRelation(s.arguments[0] ?? s, 'accessible.relation requires a string relation key.');
      const mode = pick(spec, 'mode');
      if (mode !== undefined && mode !== 'replace' && mode !== 'append')
        badRelation(
          host.at(spec, 'mode', s),
          'accessible.relation mode must be replace or append.'
        );
      const target = pick(spec, 'target');
      if (pick(target, 'kind') === 'partGroup') {
        if (
          relationKey !== 'labelledBy' &&
          relationKey !== 'describedBy' &&
          relationKey !== 'controls'
        )
          badRelation(
            s.arguments[0] ?? s,
            'An ordered part group requires a list-valued relation.'
          );
        if (mode === 'replace')
          badRelation(host.at(spec, 'mode', s), 'Part relationships append owned tokens.');
        if (
          cap.meta?.relations?.some((entry) => entry.key === relationKey) ||
          cap.meta?.relationGroups?.some((entry) => entry.key === relationKey)
        )
          badRelation(s, 'An ordered part relation owns its complete group.');
        const family = host.familyOf(pick(target, 'family'), host.at(target, 'family', s));
        const role = pick(target, 'role');
        if (typeof role !== 'string' || !family.roles.some((item) => item.name === role))
          badRelation(
            host.at(target, 'role', s),
            'An ordered part target requires a declared anatomy role.'
          );
        const includeSelf = pick(target, 'includeSelf');
        if (
          includeSelf !== undefined &&
          (includeSelf !== true ||
            relationKey !== 'labelledBy' ||
            !comp.capabilities.some((c) => c.kind === 'anatomy' && c.meta?.family === family.id))
        )
          badRelation(
            host.at(target, 'includeSelf', s),
            'An ordered label group may append its claimed source.'
          );
        const at = host.at(target, 'keys', s);
        const keys = host.asHandle(pick(target, 'keys'));
        const list = host.internTextList(host.spanOf(at));
        if (!reads(keys) || keys.type !== list)
          badRelation(at, 'Ordered part keys require a text-list read handle.');
        cap.meta = {
          ...cap.meta,
          relationGroups: [
            ...(cap.meta?.relationGroups ?? []),
            {
              key: relationKey as 'labelledBy' | 'describedBy' | 'controls',
              family: family.id,
              role: role as string,
              keys: { fn: host.readOf(comp, 'acc_relation_keys', keys, list, at) },
              ...(includeSelf === true ? { includeSelf: true as const } : {}),
            },
          ],
        };
        return;
      }
      if (cap.meta?.relationGroups?.some((entry) => entry.key === relationKey))
        badRelation(s, 'An ordered part relation owns its complete group.');
      let targetValue: NonNullable<
        NonNullable<IR.CapabilityMetaByKind['accessible']['relations']>[number]
      >['target'];
      if (pick(target, 'kind') === 'part') {
        const family = host.familyOf(pick(target, 'family'), host.at(target, 'family', s));
        const role = pick(target, 'role');
        if (typeof role !== 'string' || !family.roles.some((item) => item.name === role))
          badRelation(
            host.at(target, 'role', s),
            'accessible.relation part target requires a declared anatomy role.'
          );
        targetValue = {
          kind: 'part',
          family: family.id,
          role,
          key: textInput(
            pick(target, 'key'),
            'acc_relation_key',
            host.at(target, 'key', s),
            'accessible.relation target key'
          ),
        };
      } else {
        targetValue = textInput(
          target,
          'acc_relation_target',
          host.at(spec, 'target', s),
          'accessible.relation target'
        );
      }
      cap.meta = {
        ...cap.meta,
        relations: [
          ...(cap.meta?.relations ?? []),
          {
            key: relationKey,
            target: targetValue,
            ...(mode === undefined ? {} : { mode }),
          },
        ],
      };
    }),
    state: host.authFn('state', (s, ...args) => {
      if (args.length !== 2 && args.length !== 3)
        badTrait(s, 'accessible.state requires 2 or 3 arguments.');
      const [k, x, options] = args;
      if (typeof k !== 'string' || !Object.hasOwn(AUTHORING_ACCESSIBLE_STATE_SPECS, k))
        badTrait(
          s.arguments[0] ?? s,
          `accessible.state requires one of: ${AUTHORING_ACCESSIBLE_STATE_KEYS.join(', ')}.`
        );
      const stateKey = k as AuthoringAccessibleStateKey;
      if (ins.some((entry) => entry.name === stateKey))
        badTrait(s.arguments[0] ?? s, `Duplicate accessible.state(${stateKey}) declaration.`);
      const spec = AUTHORING_ACCESSIBLE_STATE_SPECS[stateKey];
      const at = s.arguments[1] ?? s;
      const h = host.asHandle(x);
      if (!reads(h)) badTrait(at, `accessible.state(${stateKey}) requires a read handle.`);
      const values = ('values' in spec ? spec.values : []).filter((value) => value !== '');
      const list = values.join(' | ');
      const { types, label } = ACCESSIBLE_STATE_READS[spec.kind];
      const type = types.find((type) =>
        type === 'text' ? host.textValues(h) !== undefined : h.type === type
      );
      if (!type)
        badTrait(at, `accessible.state(${stateKey}) requires a ${label(list)} read handle.`);
      if (type === 'text' && values.length) {
        const absent = stateKey === 'expanded' || (spec.kind === 'enum' && 'allowEmpty' in spec);
        if (!host.valuesIn(h, absent ? ['', ...values] : values))
          badTrait(at, `accessible.state(${stateKey}) requires values in ${list}.`);
      }
      if (options === undefined) {
        add(stateKey, `acc_${stateKey}`, h, type, at, s);
        return;
      }
      const optAt = s.arguments[2] ?? s;
      host.setupOptions(options, ['when'], optAt, 'accessible.state', false);
      if (
        spec.kind !== 'finite-number' &&
        spec.kind !== 'text' &&
        stateKey !== 'orientation' &&
        stateKey !== 'multiSelectable'
      )
        badTrait(optAt, `accessible.state(${stateKey}) cannot be conditional.`);
      const when = host.asHandle(pick(options, 'when'));
      if (!reads(when) || when.type !== 'bool')
        badTrait(optAt, 'accessible.state when requires a boolean read handle.');
      if (stateKey === 'multiSelectable') {
        // Unlike number/text sentinels, false is an explicit accessible state.
        // Keep both read handles typed, and let the host omit only a disabled guard.
        add(stateKey, `acc_${stateKey}`, h, type, at, s);
        add('multiSelectableWhen', 'acc_multiSelectableWhen', when, 'bool', optAt, s);
        return;
      }
      // Reuse the same absent values that an explicit derived range input uses.
      const name = `acc_${stateKey}`;
      const id = comp.nextId(name);
      const source = host.spanOf(s);
      const value: IR.Expr = {
        kind: 'cond',
        test: { kind: when.kind, id: when.id },
        then: { kind: h.kind, id: h.id },
        else: host.litOf(spec.kind === 'finite-number' ? NaN : '')!.expr,
      };
      comp.behaviors.push({
        binding: { id, name, type: h.type, source },
        phase: 'pure',
        params: [],
        dependencies: [when.id, h.id],
        body: [{ kind: 'return', value, source }],
      });
      ins.push({ name: stateKey, fn: id, source });
    }),
    tree: m('tree', 1, (s, spec) => {
      host.setupOptions(spec, ['hidden'], s.arguments[0] ?? s, 'accessible.tree', false);
      if (ins.some((entry) => entry.name === 'treeHidden'))
        badTrait(s.arguments[0] ?? s, 'Duplicate accessible.tree declaration.');
      const at = init(host.at(spec, 'hidden', s));
      const hidden = input(pick(spec, 'hidden'), 'bool', at, 'accessible.tree.hidden');
      add('treeHidden', 'acc_tree_hidden', hidden, 'bool', at, s);
    }),
    action: host.authFn('action', (s, ...args) => {
      if (args.length !== 2 && args.length !== 3)
        badTrait(s, 'accessible.action requires 2 or 3 arguments.');
      const [key, x, route] = args;
      if (key !== 'activate')
        badTrait(s.arguments[0] ?? s, 'accessible.action requires the activate key.');
      const fn = action(x, s.arguments[1] ?? s);
      if (route !== undefined) {
        const at = s.arguments[2] ?? s;
        host.setupOptions(route, ['event'], at, 'accessible.action', false);
        if (
          pick(route, 'event') !== 'press.commit' ||
          !comp.connections.some(
            (c) => c.event === 'press.commit' && c.scope !== 'global' && c.fn === fn
          )
        )
          badTrait(at, 'accessible.action requires a matching local press.commit binding.');
      }
      cap.callback = fn;
    }),
  });
}

function traitControlLabel(ctx: TraitHelpers, cap: IR.CapabilityUse<'control-label'>): object {
  const { host, add, input, action, comp } = ctx;
  const member = (
    kind: 'label' | 'target',
    declare: (s: ts.CallExpression, value: unknown) => void
  ) =>
    host.authFn(kind, (s, ...args) => {
      if (args.length < 1 || args.length > 2)
        badTrait(s, `control-label.${kind} expects one declaration and an optional anatomy pair.`);
      const pair = args[1];
      if ((pair !== undefined || cap.meta?.pair) && (cap.callback || cap.meta?.kind))
        badTrait(s, 'An anatomy pair requires a single control label declaration.');
      if (pair !== undefined) {
        const at = s.arguments[1] ?? s;
        host.setupOptions(
          pair,
          ['family', 'labelRole', 'targetRole'],
          at,
          'control-label pair',
          false
        );
        const family = host.familyOf(pick(pair, 'family'), at);
        const labelRole = pick(pair, 'labelRole'),
          targetRole = pick(pair, 'targetRole');
        if (
          typeof labelRole !== 'string' ||
          typeof targetRole !== 'string' ||
          labelRole === targetRole ||
          ![labelRole, targetRole].every((role) => family.roles.some((r) => r.name === role)) ||
          !comp.capabilities.some(
            (c) =>
              c.kind === 'anatomy' &&
              c.meta?.family === family.id &&
              c.meta.role === (kind === 'label' ? labelRole : targetRole)
          )
        )
          badTrait(at, 'Control label requires a matching anatomy claim and distinct roles.');
        (cap.meta ??= {}).pair = { family: family.id, labelRole, targetRole };
      }
      declare(s, args[0]);
    });
  return host.run.obj({
    target: member('target', (s, x) => {
      const id = action(x, s.arguments[0] ?? s);
      cap.meta ??= {};
      cap.callback = id;
    }),
    label: member('label', (s, cfg) => {
      host.setupOptions(
        cfg,
        ['naming', 'activation'],
        s.arguments[0] ?? s,
        'control-label.label',
        false
      );
      if (cap.meta?.kind === 'label') badTrait(s, 'Duplicate control-label.label declaration.');
      const options = (['naming', 'activation'] as const).map((key) => {
        const at = init(host.at(cfg, key, s));
        return { key, at, option: input(pick(cfg, key), 'bool', at, 'control-label.label') };
      });
      const meta = (cap.meta ??= {});
      meta.kind = 'label';
      for (const { key, at, option } of options)
        if (option.kind === 'value') meta[key] = option.value as boolean;
        else add(key, `label_${key}`, option, 'bool', at);
    }),
  });
}

export function lowerTrait(
  host: ProducerHost,
  name: (typeof AUTHORING_TRAIT_EXPORTS)[number],
  a: unknown[],
  site: ts.CallExpression
): unknown {
  const comp = host.cur ?? fail('producer/setup', site, `${name} runs outside setup.`),
    trait = TRAIT_CAPS[name];
  const cap =
    (trait.kind !== 'focusScope' && comp.capabilities.find((c) => c.kind === trait.kind)) ||
    host.lowerCap(comp, trait.kind, site, trait.takesConfig ? a[0] : undefined);
  /** Reads `h` as a capability input. `source` is where the input itself was declared. */
  const add = (
    key: string,
    hint: string,
    h: HandleValue,
    type: IR.ValueType,
    at: ts.Node,
    source = at
  ) =>
    (cap.inputs as IR.CapabilityProp[]).push({
      name: key,
      fn: host.readOf(comp, hint, h, type, at),
      source: host.spanOf(source),
    });
  const m = (n: string, count: number, f: (s: ts.CallExpression, ...x: unknown[]) => void) =>
    host.authFn(n, (s, ...x) => {
      if (x.length !== count)
        badTrait(s, `${name}.${n} requires ${count} argument${count === 1 ? '' : 's'}.`);
      f(s, ...x);
    });
  const input = (v: unknown, expected: 'bool' | 'text', at: ts.Node, what: string): HandleValue => {
    const h = host.asHandle(v);
    const valid = reads(h)
      ? expected === 'text'
        ? host.textValues(h) !== undefined
        : h.type === expected
      : h.kind === 'value' && typeof h.value === (expected === 'bool' ? 'boolean' : 'string');
    if (!valid)
      badTrait(
        at,
        `${what} requires a ${expected === 'bool' ? 'boolean' : 'text'} value or read handle.`
      );
    return h;
  };
  /** Authored text, or the behavior that reads it. */
  const textInput = (v: unknown, hint: string, at: ts.Node, what: string) => {
    const h = input(v, 'text', at, what);
    return h.kind === 'value'
      ? (h.value as string)
      : { fn: host.readOf(comp, hint, h, 'text', at) };
  };
  const action = (v: unknown, at: ts.Node) => {
    const h = host.asHandle(v);
    const fn = h.kind === 'action' && comp.behaviors.find((fn) => fn.binding.id === h.id);
    if (!fn || fn.params.length !== 0 || fn.binding.type !== 'unit')
      rejectSource(
        DIAGNOSTIC_CODES.capabilityCallback,
        'capability-callback',
        at,
        `${name} requires an action handle with no arguments and a unit result.`
      );
    return fn.binding.id;
  };

  const helpers: TraitHelpers = { host, comp, add, m, input, textInput, action };
  if (cap.kind === 'focus') return traitFocus(helpers, cap, site);
  if (cap.kind === 'accessible') return traitAccessible(helpers, cap);
  if (cap.kind === 'control-label') return traitControlLabel(helpers, cap);
  if (cap.kind === 'focusScope')
    return focusScopeViewHandle(host, cap as IR.CapabilityUse<'focusScope'>);
  return undefined;
}
