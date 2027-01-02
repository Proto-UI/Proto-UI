/** Flutter capability wrappers, root tree finishing, and build() method assembly. */
import { OVERLAY_LAYOUT_INPUTS } from '../../ir/overlay-layout.ts';
import {
  lookupDataType,
  type CapabilityUse,
  type ComponentBody,
  type PresenceEndpoint,
  type PresenceLength,
  type PresencePath,
  type PresenceTranslation,
  type ViewNode,
} from '../../ir.ts';
import { hasEdgeLayout, PRESENCE_CASES } from '../../capabilities.ts';
import { NameAllocator } from '../../emit/names.ts';
import { CLASS_RESERVED, LOCAL_RESERVED } from '../../emit/dart-names.ts';
import type { Arg, Expr, Member, Stmt } from '../../emit/dart-ast.ts';
import {
  bin,
  call,
  capInputExpr,
  disabledExpr,
  member,
  name,
  named,
  type FlutterBodyContext,
} from './ast.ts';
import { wrapFocusAndKeys } from './events.ts';
import { FLUTTER_SEMANTICS_ROLES } from '../../ir/flutter-roles.ts';
import { textChoices } from '../../semantic/text-choices.ts';

export interface FlutterWrapState {
  tree: Expr;
  shownPart: { family: string; key: Expr } | undefined;
  controlTargets: Expr | undefined;
}

function wrapAccessibleCapability(
  ctx: FlutterBodyContext,
  cap: CapabilityUse<'accessible'>,
  state: FlutterWrapState
): void {
  const { body, controls, controlsField, lowered } = ctx;
  const { fw, flags, declarations } = ctx.lib;
  const args: Arg[] = [];
  const label = capInputExpr(lowered, cap, 'name');
  // Flutter Switch sets `toggled` (never `checked`) for an on/off state.
  const switchRole = cap.meta?.role === 'switch';
  const toggled = switchRole
    ? capInputExpr(lowered, cap, 'checked')
    : capInputExpr(lowered, cap, 'pressed');
  const disabled = capInputExpr(lowered, cap, 'disabled');
  const checkedInput = cap.inputs.find((input) => input.name === 'checked');
  const checked = capInputExpr(lowered, cap, 'checked');
  const level = capInputExpr(lowered, cap, 'level');
  const readOnly = capInputExpr(lowered, cap, 'readOnly');
  const required = capInputExpr(lowered, cap, 'required');
  const expanded = capInputExpr(lowered, cap, 'expanded');
  const selected = capInputExpr(lowered, cap, 'selected');
  const valueText = capInputExpr(lowered, cap, 'valueText');
  const valueNow = capInputExpr(lowered, cap, 'valueNow');
  const valueMin = capInputExpr(lowered, cap, 'valueMin');
  const valueMax = capInputExpr(lowered, cap, 'valueMax');
  const live = capInputExpr(lowered, cap, 'live');
  const staticRole = cap.meta?.role;
  const dynamicRole = capInputExpr(lowered, cap, 'role');
  if (cap.meta?.role === 'button') args.push(named('button', { kind: 'bool', value: true }));
  if (cap.meta?.role === 'heading') {
    if (level) args.push(named('headingLevel', call(member(level, 'toInt'))));
    else args.push(named('header', { kind: 'bool', value: true }));
  }
  if (cap.meta?.role === 'group')
    args.push(
      named('container', { kind: 'bool', value: true }),
      named('explicitChildNodes', { kind: 'bool', value: true })
    );
  const semanticsRole =
    {
      menuitemcheckbox: 'menuItemCheckbox',
      menuitemradio: 'menuItemRadio',
      radiogroup: 'radioGroup',
      tab: 'tab',
      tablist: 'tabBar',
      tabpanel: 'tabPanel',
    }[String(staticRole)] ??
    (staticRole && Object.hasOwn(FLUTTER_SEMANTICS_ROLES, staticRole)
      ? FLUTTER_SEMANTICS_ROLES[staticRole as keyof typeof FLUTTER_SEMANTICS_ROLES]
      : undefined);
  if (semanticsRole) {
    flags.usesSemantics = true;
    args.push(named('role', member(name('SemanticsRole'), semanticsRole)));
  }
  if (dynamicRole) {
    const roleInput = cap.inputs.find((input) => input.name === 'role')!;
    const choices = [...(textChoices(ctx.lib.unit.ir.types, body)(roleInput.fn) ?? [])].filter(
      (value) => value !== ''
    );
    let roleExpr: Expr = { kind: 'null' };
    for (const value of choices.toReversed()) {
      const mapped = FLUTTER_SEMANTICS_ROLES[value as keyof typeof FLUTTER_SEMANTICS_ROLES];
      if (!mapped) continue;
      roleExpr = {
        kind: 'cond',
        test: bin('==', dynamicRole, { kind: 'string', value }),
        then: member(name('SemanticsRole'), mapped),
        else: roleExpr,
      };
    }
    if (roleExpr.kind !== 'null') {
      flags.usesSemantics = true;
      args.push(named('role', roleExpr));
    }
  }
  if (staticRole === 'slider') args.push(named('slider', { kind: 'bool', value: true }));
  if (staticRole === 'textbox') args.push(named('textField', { kind: 'bool', value: true }));
  // Flutter's debug role check requires a finite value and min < max on a progressBar role.
  if (cap.meta?.role === 'progressbar') {
    flags.usesSemantics = true;
    args.push(
      named('role', {
        kind: 'cond',
        test: bin('&&', member(valueNow!, 'isFinite'), bin('<', valueMin!, valueMax!)),
        then: member(name('SemanticsRole'), 'progressBar'),
        else: { kind: 'null' },
      })
    );
  }
  if (staticRole === 'radio' || staticRole === 'menuitemradio')
    args.push(named('inMutuallyExclusiveGroup', { kind: 'bool', value: true }));
  const holdsMembers = staticRole === 'tablist' || staticRole === 'radiogroup';
  if (holdsMembers || staticRole === 'tabpanel')
    args.push(named('container', { kind: 'bool', value: true }));
  // A tab bar may only hold tabs, and a radio group finds its choices, each in a node of its own.
  if (holdsMembers) args.push(named('explicitChildNodes', { kind: 'bool', value: true }));
  const keyValue = (key: string | { readonly fn: string }): Expr =>
    typeof key === 'string' ? { kind: 'string', value: key } : lowered.value(key.fn);
  // Validation refuses a node that asks for both.
  const hidden = capInputExpr(lowered, cap, 'hidden') ?? capInputExpr(lowered, cap, 'treeHidden');
  // Relational identifiers belong to the family. Other nodes keep the authored identifier.
  const ownPart = cap.meta?.parts?.[0];
  if (ownPart?.role && declarations.registers(ownPart.family, ownPart.role)) {
    const key = keyValue(ownPart.key);
    args.push(
      named('identifier', call(member(ctx.roleParts(ownPart.family, ownPart.role), 'idOf'), [key]))
    );
    const shown = [
      capInputExpr(lowered, ctx.capOf('presence'), 'present'),
      hidden && ({ kind: 'unary', op: '!', expr: hidden } satisfies Expr),
    ].filter((test) => test !== undefined);
    state.shownPart = {
      family: ownPart.family,
      key: shown.length
        ? {
            kind: 'cond',
            test: shown.reduce((left, right) => bin('&&', left, right)),
            then: key,
            else: { kind: 'null' },
          }
        : key,
    };
  } else {
    const identifier: Expr | undefined =
      cap.meta?.id !== undefined
        ? { kind: 'string', value: cap.meta.id }
        : capInputExpr(lowered, cap, 'id');
    if (identifier) args.push(named('identifier', identifier));
  }
  if (controls.length) {
    args.push(named('controlsNodes', name(controlsField)));
    state.controlTargets = {
      kind: 'list',
      items: controls.map(({ target }) => {
        if (typeof target === 'string') return { kind: 'string', value: target };
        if ('fn' in target) return lowered.value(target.fn);
        return call(member(ctx.roleParts(target.family, target.role), 'controlled'), [
          keyValue(target.key),
        ]);
      }),
    };
  }
  if (label) args.push(named('label', label));
  if (toggled) args.push(named('toggled', toggled));
  if (checked && checkedInput && !switchRole) {
    const checkedType = body.behaviors.find((fn) => fn.binding.id === checkedInput.fn)?.binding
      .type;
    if (checkedType === 'bool') {
      args.push(named('checked', checked));
    } else {
      const isMixed: Expr = {
        kind: 'binary',
        op: '==',
        left: checked,
        right: { kind: 'string', value: 'mixed' },
      };
      const isTrue: Expr = {
        kind: 'binary',
        op: '==',
        left: checked,
        right: { kind: 'string', value: 'true' },
      };
      args.push(
        named('checked', {
          kind: 'cond',
          test: isMixed,
          then: { kind: 'null' },
          else: isTrue,
        }),
        named('mixed', isMixed)
      );
    }
  }
  if (readOnly) args.push(named('readOnly', readOnly));
  if (required) args.push(named('isRequired', required));
  const invalid = capInputExpr(lowered, cap, 'invalid');
  if (invalid) {
    flags.usesSemantics = true;
    const result = (value: string) => member(name('SemanticsValidationResult'), value);
    args.push(
      named('validationResult', {
        kind: 'cond',
        test: invalid,
        then: result('invalid'),
        else: result('none'),
      })
    );
  }
  if (expanded) {
    const fn = cap.inputs.find((input) => input.name === 'expanded')!.fn;
    const text = body.behaviors.find(({ binding }) => binding.id === fn)?.binding.type !== 'bool';
    const is = (value: string): Expr => ({
      kind: 'binary',
      op: '==',
      left: expanded,
      right: { kind: 'string', value },
    });
    args.push(
      named(
        'expanded',
        text ? { kind: 'cond', test: is(''), then: { kind: 'null' }, else: is('true') } : expanded
      )
    );
  }
  if (selected) args.push(named('selected', selected));
  if (live) {
    const liveRole =
      staticRole === 'alert' || staticRole === 'status'
        ? ({ kind: 'bool', value: false } as const)
        : dynamicRole
          ? {
              kind: 'unary' as const,
              op: '!' as const,
              expr: bin(
                '||',
                bin('==', dynamicRole, { kind: 'string', value: 'alert' }),
                bin('==', dynamicRole, { kind: 'string', value: 'status' })
              ),
            }
          : undefined;
    if (liveRole?.kind !== 'bool' || liveRole.value)
      args.push(
        named(
          'liveRegion',
          liveRole
            ? bin('&&', bin('==', live, { kind: 'string', value: 'polite' }), liveRole)
            : bin('==', live, { kind: 'string', value: 'polite' })
        )
      );
  }
  const rangeText = (value: Expr): Expr => ({
    kind: 'cond',
    test: member(value, 'isFinite'),
    then: call(name(ctx.host.support('protoFormatNumber')), [value]),
    else: { kind: 'null' },
  });
  if (valueMin) args.push(named('minValue', rangeText(valueMin)));
  if (valueMax) args.push(named('maxValue', rangeText(valueMax)));
  if (valueText || valueNow) {
    const nowValue: Expr = valueNow ? rangeText(valueNow) : { kind: 'null' };
    args.push(
      named(
        'value',
        valueText
          ? { kind: 'cond', test: member(valueText, 'isEmpty'), then: nowValue, else: valueText }
          : nowValue
      )
    );
  }
  if (disabled) args.push(named('enabled', { kind: 'unary', op: '!', expr: disabled }));
  if (cap.callback)
    args.push(
      named('onTap', {
        kind: 'arrow',
        value: call(lowered.entry(cap.callback)),
      })
    );
  if (args.length || !hidden)
    state.tree = call(name(fw('Semantics')), [...args, named('child', state.tree)]);
  // Assistive technology does not reach what was painted before a modal layer.
  const modal = capInputExpr(lowered, cap, 'modal');
  if (modal && !(modal.kind === 'bool' && !modal.value))
    state.tree = call(name(fw('BlockSemantics')), [
      named('blocking', modal),
      named('child', state.tree),
    ]);
  if (hidden)
    state.tree = call(name(fw('ExcludeSemantics')), [
      named('excluding', hidden),
      named('child', state.tree),
    ]);
}

function wrapAxisCapability(
  ctx: FlutterBodyContext,
  cap: CapabilityUse<'axis'>,
  state: FlutterWrapState
): void {
  const { body, lowered, host, axisCtrl } = ctx;
  if (!axisCtrl || !cap.callback) return;
  const args: Arg[] = [
    named('controller', name(axisCtrl)),
    named('mode', { kind: 'string', value: cap.mode ?? 'horizontal' }),
  ];
  const modeValue = capInputExpr(lowered, cap, 'mode');
  if (modeValue) args.push(named('modeValue', { kind: 'arrow', value: modeValue }));
  for (const key of ['reverse', 'disabled', 'readOnly', 'direction', 'epoch'] as const) {
    const value = capInputExpr(lowered, cap, key);
    if (value) args.push(named(key, { kind: 'arrow', value }));
  }
  args.push(
    named(
      'activation',
      member(
        name(host.support('ProtoAxisActivation')),
        cap.policies?.activation === 'directional' ? 'directional' : 'immediate'
      )
    ),
    named(
      'contactBasis',
      member(
        name(host.support('ProtoAxisContactBasis')),
        cap.policies?.contactBasis === 'cancel-on-extent-change'
          ? 'cancelOnExtentChange'
          : 'preserveStart'
      )
    )
  );
  const basis = capInputExpr(lowered, cap, 'contactBasis');
  if (basis) args.push(named('contactBasisValue', { kind: 'arrow', value: basis }));
  const regions = cap.meta?.regions;
  const { inputRole = 'root', geometryRole = 'root' } = regions ?? {};
  if (regions && geometryRole !== inputRole)
    args.push(named('region', partContexts(ctx, regions.family, [geometryRole])));
  if (regions?.travelRole)
    args.push(named('travel', partContexts(ctx, regions.family, [regions.travelRole])));
  if (regions?.originRole)
    args.push(
      named('origin', partContexts(ctx, regions.family, [regions.originRole], 'orderedContexts'))
    );
  if (regions?.deltaBasisRole)
    args.push(named('deltaBasis', partContexts(ctx, regions.family, [regions.deltaBasisRole])));
  args.push(named('onSample', sampleClosure(ctx, cap.callback!, 'ProtoAxisSample')));
  args.push(named('child', state.tree));
  state.tree = call(name(host.support('ProtoAxis')), args);
}

/** Reads the mounted parts of these roles when it is called. */
function partContexts(
  ctx: FlutterBodyContext,
  family: string,
  roles: readonly string[],
  read: 'contexts' | 'orderedContexts' = 'contexts'
): Expr {
  const lists = roles.map((role): Expr => {
    const parts = ctx.roleParts(family, role);
    const contexts = call(member(parts, read));
    // Only the root of the family always has the parts.
    return parts.kind === 'member' && parts.nullAware
      ? bin('??', contexts, {
          kind: 'list',
          const: true,
          type: { name: ctx.lib.fw('BuildContext') },
          items: [],
        })
      : contexts;
  });
  return {
    kind: 'arrow',
    value:
      lists.length === 1
        ? lists[0]!
        : { kind: 'list', items: lists.map((expr) => ({ kind: 'spread', expr })) },
  };
}

/** Hands a sample of the support library to an action, as the record that the action takes. */
function sampleClosure(ctx: FlutterBodyContext, callback: string, type: string): Expr {
  const { body, host, lowered } = ctx;
  const cb = body.behaviors.find((behavior) => behavior.binding.id === callback);
  if (!cb) throw new Error(`Flutter internal error: missing sample callback ${callback}.`);
  const sampleType = { name: host.support(type) };
  const [param] = cb.params;
  const record = param && lookupDataType(ctx.lib.unit.ir.types, param.type);
  if (param && record?.kind !== 'record')
    throw new Error('Flutter internal error: a sample callback parameter is not a record.');
  const args =
    param && record?.kind === 'record'
      ? [
          call(
            name(lowered.type(param.type).name),
            record.fields.map((field) => named(field.name, member(name('sample'), field.name)))
          ),
        ]
      : [];
  return {
    kind: 'closure',
    params: [{ name: param ? 'sample' : '_', type: sampleType }],
    body: [{ kind: 'expr', expr: call(lowered.entry(callback), args) }],
  };
}

/** A presence that tells its phases, or that keeps an overlay, stands around the whole view. */
export const presenceAround = (ctx: FlutterBodyContext): CapabilityUse<'presence'> | undefined => {
  const presence = ctx.capOf('presence');
  const { interrupt } = presence?.policies ?? {};
  const turns =
    !presence?.inputs.some(({ name }) => name === 'interrupt') &&
    (interrupt ?? 'reverse') === 'reverse';
  return ctx.asked.has('presence') ||
    presence?.callback ||
    presence?.meta?.path ||
    ctx.overlayCap ||
    !turns
    ? presence
    : undefined;
};

/** Whether the layer is open. One that leaves is not. */
const layerOpen = (ctx: FlutterBodyContext): Arg[] => {
  const open =
    capInputExpr(ctx.lowered, ctx.overlayCap, 'open') ??
    capInputExpr(ctx.lowered, ctx.capOf('presence'), 'present');
  return open && !(open.kind === 'bool' && open.value) ? [named('open', open)] : [];
};

const POSITION_INPUTS = {
  placement: 'side',
  align: 'align',
  x: 'x',
  y: 'y',
  anchorWidth: 'anchorWidth',
  anchorHeight: 'anchorHeight',
  sideOffset: 'sideOffset',
  overAnchor: 'overAnchor',
  alignOffset: 'alignOffset',
  avoidCollisions: 'avoidCollisions',
  collisionPadding: 'collisionPadding',
} as const;

function entryArgs(
  lowered: FlutterBodyContext['lowered'],
  cap: CapabilityUse<'focusScope'>
): Arg[] {
  const chosen = capInputExpr(lowered, cap, 'entry');
  if (chosen) return [named('entry', chosen)];
  const { entry } = cap.policies ?? {};
  return entry && entry !== 'first' ? [named('entry', { kind: 'string', value: entry })] : [];
}

/** The layout of a panel on one edge of the page. */
function edgePanel({ host, lowered }: FlutterBodyContext, cap: CapabilityUse<'overlay'>): Expr {
  const read = (name: keyof typeof OVERLAY_LAYOUT_INPUTS): Expr | undefined => {
    const policies: Readonly<Record<string, string | undefined>> = cap.policies ?? {};
    const fixed = policies[name];
    return (
      capInputExpr(lowered, cap, name) ?? (fixed ? { kind: 'string', value: fixed } : undefined)
    );
  };
  const field = (to: string, value: Expr | undefined) => (value ? [named(to, value)] : []);
  const limit = (side: 'layoutMinimum' | 'layoutMaximum'): Expr | undefined => {
    const [unit, value] = [read(`${side}Unit`), read(`${side}Value`)];
    return unit && value && call(name(host.support('ProtoLimit')), [unit, value]);
  };
  const settles = read('layoutSettleWhen');
  return call(name(host.support('ProtoEdgePanel')), [
    ...field('edge', read('layoutEdge')),
    ...field('extent', read('layoutExtent')),
    ...field('fraction', read('layoutFraction')),
    ...field('minimum', limit('layoutMinimum')),
    ...field('maximum', limit('layoutMaximum')),
    ...field('displacement', read('layoutDisplacement')),
    ...field('inset', read('layoutInsetSize')),
    ...field('insetUntil', read('layoutInsetUntil')),
    ...field('settles', settles),
    ...field('response', read('layoutSettleResponse')),
    ...field('damping', read('layoutSettleDamping')),
  ]);
}

function overlayWidget(ctx: FlutterBodyContext, shown: Expr, tree: Expr): Expr {
  const { overlayCap, host, lowered } = ctx;
  const positioning = ctx.capOf('positioning');
  const args = [named('open', shown)];
  if (ctx.capOf('presence')?.policies?.content === 'retain')
    args.push(named('retainContent', { kind: 'bool', value: true }));
  if (positioning) {
    const at = overlayCap!.meta?.regions;
    const point = capInputExpr(lowered, positioning, 'x')
      ? (capInputExpr(lowered, positioning, 'atPoint') ?? { kind: 'bool', value: true })
      : ({ kind: 'bool', value: false } as const);
    const role = at?.anchor ?? at?.trigger;
    if (at && role && !(point.kind === 'bool' && point.value)) {
      const parts = partContexts(ctx, at.family, [role]);
      args.push(
        named(
          'anchors',
          point.kind === 'bool'
            ? parts
            : { kind: 'cond', test: point, then: { kind: 'null' }, else: parts }
        )
      );
    }
    const policies = positioning.policies ?? {};
    args.push(
      named(
        'position',
        call(
          name(host.support('ProtoPosition')),
          Object.entries(POSITION_INPUTS).flatMap(([input, field]) => {
            const fixed = (policies as Record<string, string | undefined>)[input];
            const value =
              capInputExpr(lowered, positioning, input) ??
              (fixed ? ({ kind: 'string', value: fixed } as const) : undefined);
            return value ? [named(field, value)] : [];
          })
        )
      )
    );
  } else if (overlayCap && hasEdgeLayout(overlayCap))
    args.push(named('panel', edgePanel(ctx, overlayCap)));
  else if (overlayCap?.meta?.availableSpace)
    args.push(named('space', { kind: 'bool', value: true }));
  if (overlayCap?.meta?.layerRole?.endsWith('-content'))
    args.push(named('above', { kind: 'bool', value: true }));
  return call(name(host.support('ProtoOverlay')), [...args, named('child', tree)]);
}

function presencePath(ctx: FlutterBodyContext, cap: CapabilityUse<'presence'>): Expr | undefined {
  const path = cap.meta?.path;
  if (!path) return undefined;
  const { host, lowered } = ctx;
  const { closed, entered, easing = [0.2, 0, 0, 1], channelEasing } = path;
  const chosen = [closed, entered].some(({ translate }) => translate && 'cases' in translate);
  const fixed = (support: string, args: Expr[]): Expr => ({
    kind: 'call',
    // Without a choice the whole path is one constant.
    ...(chosen ? { const: true } : {}),
    fn: name(host.support(support)),
    args,
  });
  const double = (value: number): Expr => ({ kind: 'double', value });
  const length = ({ px, ownBox, containingBlock }: PresenceLength, inner: boolean): Expr =>
    ({
      ...(fixed('ProtoPathLength', [double(px), double(ownBox ?? containingBlock ?? 0)]) as object),
      ...(inner ? { const: undefined } : {}),
    }) as Expr;
  const shift = (of: PresenceTranslation) =>
    fixed(
      'ProtoPathShift',
      of.map((side) => length(side, true))
    );
  const translation = (end: 'closed' | 'entered', { translate }: PresenceEndpoint): Expr => {
    if (!('cases' in translate!)) return shift(translate!);
    return {
      kind: 'switchExpr',
      subject: capInputExpr(lowered, cap, PRESENCE_CASES[end])!,
      cases: Object.entries(translate.cases).map(([key, of]) => ({
        on: { kind: 'string', value: key },
        value: shift(of),
      })),
      fallback: name('null'),
    };
  };
  const channel = (of: keyof PresenceEndpoint, from: Expr, to: Expr) => {
    const curve = (channelEasing?.[of] ?? easing).map(double);
    return call(name(host.support('ProtoPathChannel')), [
      from,
      to,
      {
        kind: 'call',
        ...(chosen ? { const: true } : {}),
        fn: name(ctx.lib.fw('Cubic')),
        args: curve,
      },
    ]);
  };
  return {
    kind: 'call',
    ...(chosen ? {} : { const: true }),
    fn: name(host.support('ProtoPresencePath')),
    args: [
      ...(closed.opacity === undefined
        ? []
        : [named('opacity', channel('opacity', double(closed.opacity), double(entered.opacity!)))]),
      ...(closed.top
        ? [named('top', channel('top', length(closed.top, false), length(entered.top!, false)))]
        : []),
      ...(closed.translate
        ? [
            named(
              'translate',
              channel('translate', translation('closed', closed), translation('entered', entered))
            ),
          ]
        : []),
    ],
  };
}

function presenceWidget(
  ctx: FlutterBodyContext,
  cap: CapabilityUse<'presence'>,
  inner: (there: Expr) => Expr
): Expr {
  const { host, lowered } = ctx;
  const motion = ctx.capOf('motion');
  const path = presencePath(ctx, cap);
  const targets = ['scale', 'grow', 'growAcross', 'opacity'].flatMap((input) => {
    const value = capInputExpr(lowered, motion, input);
    return value ? [named(input, value)] : [];
  });
  const untilRest = cap.mode === 'transition' && cap.policies?.until === 'motion';
  const duration = cap.mode === 'immediate' ? undefined : capInputExpr(lowered, cap, 'duration');
  const interrupt =
    capInputExpr(lowered, cap, 'interrupt') ??
    (cap.policies?.interrupt && { kind: 'string', value: cap.policies.interrupt });
  const present = capInputExpr(lowered, cap, 'present') ?? { kind: 'bool' as const, value: true };
  // A layer can open before its presence, to be measured.
  const open = capInputExpr(lowered, ctx.capOf('overlay'), 'open');
  const early = JSON.stringify(open) !== JSON.stringify(present);
  return call(name(host.support('ProtoPresence')), [
    named('present', present),
    ...(open && early ? [named('early', open)] : []),
    ...(ctx.asked.has('presence') ? [named('controls', name(ctx.asked.get('presence')!))] : []),
    ...(untilRest
      ? []
      : [named('milliseconds', duration ?? { kind: 'double' as const, value: -1 })]),
    ...(path ? [named('path', path)] : []),
    ...(interrupt && !(interrupt.kind === 'string' && interrupt.value === 'reverse')
      ? [named('interrupt', interrupt)]
      : []),
    ...(motion ? [named('motion', call(name(host.support('ProtoMotionTargets')), targets))] : []),
    ...(cap.callback
      ? [named('onSample', sampleClosure(ctx, cap.callback, 'ProtoPresenceSample'))]
      : []),
    named('builder', { kind: 'closure', params: [{ name: 'there' }], body: inner(name('there')) }),
  ]);
}

/** Stands around the focus of the part, so that it hears the keys of everything inside. */
function contextMenuInput(ctx: FlutterBodyContext, child: Expr): Expr {
  const { body, lowered, host } = ctx;
  const cap = ctx.capOf('contextMenuInput');
  if (!cap) return child;
  const disabled = capInputExpr(lowered, cap, 'disabled');
  const callback = body.behaviors.find(({ binding }) => binding.id === cap.callback)!;
  const intent = ['origin', 'x', 'y'];
  const asked = call(lowered.entry(cap.callback!), [
    call(
      name(lowered.type(callback.params[0]!.type).name),
      intent.map((field) => named(field, name(field)))
    ),
  ]);
  return call(name(host.support('ProtoContextMenuInput')), [
    ...(disabled ? [named('disabled', disabled)] : []),
    named('onIntent', {
      kind: 'closure',
      params: intent.map((field) => ({ name: field })),
      // A request that has to wait, or whose part has ended, is not taken.
      body: lowered.queue
        ? bin('??', member(member(asked, 'outcome'), 'value', true), { kind: 'bool', value: false })
        : asked,
    }),
    named('child', child),
  ]);
}

/** What the scrollbars of a family share with its surface, found through the parts of the root. */
function scrollbarsOf(ctx: FlutterBodyContext, family: string): Expr {
  return call(member(name(ctx.host.support('ProtoScrollbars')), 'of'), [ctx.familyParts(family)]);
}

/** One axis that nothing reads or moves is the framework's own scroll view. */
export const surfaceLiesInside = (ctx: FlutterBodyContext, cap: CapabilityUse<'scroll'>): boolean =>
  !cap.mode ||
  cap.mode === 'both' ||
  cap.policies?.projection === 'composed' ||
  Boolean(cap.meta?.publish) ||
  ctx.asked.has('scroll') ||
  cap.inputs.some(({ name }) => name === 'preserveAnchor');

export function scrollSurface(
  ctx: FlutterBodyContext,
  cap: CapabilityUse<'scroll'>,
  child: Expr
): Expr {
  const { chrome, publish } = cap.meta ?? {};
  const projection = cap.policies?.projection;
  // Without scrollbars of its own the family leaves them to the platform.
  const composed = projection === 'composed' || (projection !== 'system' && Boolean(chrome));
  const facts = ['position', 'visibleRatio', 'canScrollBefore', 'canScrollAfter'];
  const both = cap.mode === 'both',
    moves = ctx.asked.get('scroll'),
    anchored = capInputExpr(ctx.lowered, cap, 'preserveAnchor');
  return call(name(ctx.host.support(both ? 'ProtoScroll' : 'ProtoScrollLine')), [
    ...(both
      ? []
      : [
          named(
            'axis',
            capInputExpr(ctx.lowered, cap, 'mode') ?? { kind: 'string', value: cap.mode! }
          ),
        ]),
    ...(moves ? [named('moves', name(moves))] : []),
    ...(anchored ? [named('preservesAnchor', anchored)] : []),
    ...(chrome ? [named('bars', scrollbarsOf(ctx, chrome.family))] : []),
    ...(!both && composed ? [named('hideSystemBars', { kind: 'bool', value: true })] : []),
    ...(composed || !both ? [] : [named('showsBars', { kind: 'bool', value: false })]),
    ...(publish
      ? [
          named('onFacts', {
            kind: 'closure',
            params: ['axes', 'scrolling', 'horizontal', 'vertical'].map((fact) => ({ name: fact })),
            // In the order of `scrollFacts`.
            body: [
              {
                kind: 'expr',
                expr: call(ctx.lowered.entry(publish), [
                  name('axes'),
                  { kind: 'string', value: composed ? 'composed' : 'system' },
                  name('scrolling'),
                  ...['horizontal', 'vertical'].flatMap((axis) =>
                    facts.map((fact) => member(name(axis), fact))
                  ),
                  ...(cap.meta?.follow
                    ? ['atEnd', 'following'].map((fact) => member(name(moves!), fact))
                    : []),
                ]),
              },
            ],
          }),
        ]
      : []),
    named('child', child),
  ]);
}

/** A part that the family draws as a scrollbar or as its thumb. */
function scrollPart(ctx: FlutterBodyContext, child: Expr): Expr {
  for (const { kind, meta } of ctx.body.capabilities) {
    if (kind !== 'anatomy' || !meta || !ctx.joined.some(({ id }) => id === meta.family)) continue;
    const { scrollbars } = ctx.lib.unit.ir.families?.find(({ id }) => id === meta.family) ?? {};
    if (!scrollbars) continue;
    const bars = () => named('bars', scrollbarsOf(ctx, meta.family));
    if (meta.role === scrollbars.thumb)
      return call(name(ctx.host.support('ProtoScrollThumb')), [bars(), named('child', child)]);
    if (meta.role === scrollbars.scrollbar)
      return call(name(ctx.host.support('ProtoScrollbar')), [
        bars(),
        named('across', {
          kind: 'binary',
          op: '==',
          left: member(name('handle'), scrollbars.orientation),
          right: { kind: 'string', value: 'horizontal' },
        }),
        named('child', child),
      ]);
  }
  return child;
}

function applyFlutterCapabilityWrapper(
  ctx: FlutterBodyContext,
  cap: ComponentBody['capabilities'][number],
  state: FlutterWrapState
): void {
  const { body, roving, entryNode, host, lowered } = ctx;
  const { fw, shrink } = ctx.lib;
  switch (cap.kind) {
    case 'scroll':
      // A surface that says where it is lies inside the style of the root.
      if (surfaceLiesInside(ctx, cap)) break;
      state.tree = call(name(fw('SingleChildScrollView')), [
        named(
          'scrollDirection',
          member(name(fw('Axis')), cap.mode === 'horizontal' ? 'horizontal' : 'vertical')
        ),
        named('child', state.tree),
      ]);
      break;
    case 'presence':
      if (presenceAround(ctx)) break;
      if (cap.mode === 'immediate') {
        state.tree = {
          kind: 'cond',
          test: capInputExpr(lowered, cap, 'present')!,
          then: state.tree,
          else: shrink,
        };
        break;
      }
      if (cap.mode === 'transition' && cap.policies?.until === 'motion') break;
      state.tree = call(name(host.support('ProtoPresenceTransition')), [
        named('present', capInputExpr(lowered, cap, 'present') ?? { kind: 'bool', value: true }),
        named(
          'milliseconds',
          capInputExpr(lowered, cap, 'duration') ?? { kind: 'double', value: 0 }
        ),
        named('child', state.tree),
      ]);
      break;
    case 'accessible':
      wrapAccessibleCapability(ctx, cap, state);
      break;
    case 'geometry': {
      const request = capInputExpr(lowered, cap, 'request');
      state.tree = call(name(host.support('ProtoGeometry')), [
        named('revision', capInputExpr(lowered, cap, 'revision')!),
        ...(request ? [named('request', request)] : []),
        ...(cap.mode === 'exact' ? [named('exact', { kind: 'bool', value: true })] : []),
        ...(cap.callback
          ? [named('onSample', sampleClosure(ctx, cap.callback, 'ProtoGeometrySample'))]
          : []),
        named('child', state.tree),
      ]);
      break;
    }
    case 'axis':
      wrapAxisCapability(ctx, cap, state);
      break;
    case 'focusRoving':
      state.tree = call(name(host.support('ProtoFocus')), [
        named('focusNode', name(roving)),
        named('includeSemantics', { kind: 'bool', value: false }),
        named('child', state.tree),
      ]);
      break;
    case 'focusEntry': {
      // Without a fallback the region itself is never a stop.
      if (cap.policies?.fallback === 'none') break;
      const disabled = disabledExpr(lowered, cap);
      state.tree = call(name(host.support('ProtoFocus')), [
        ...(disabled ? [named('canRequestFocus', { kind: 'unary', op: '!', expr: disabled })] : []),
        ...(entryNode ? [named('focusNode', name(entryNode))] : []),
        named('child', state.tree),
      ]);
      break;
    }
    case 'focusScope':
      state.tree = call(name(host.support('ProtoLayerFocus')), [
        ...layerOpen(ctx),
        ...entryArgs(lowered, cap),
        ...(['trap', 'loop'] as const).flatMap((input) => {
          const value = capInputExpr(lowered, cap, input);
          return value ? [named(input, value)] : [];
        }),
        ...(cap.policies?.restore === 'previous'
          ? [named('restores', { kind: 'bool', value: true })]
          : []),
        named('child', state.tree),
      ]);
      break;
    case 'boundary': {
      const cb = body.behaviors.find((behavior) => behavior.binding.id === cap.callback);
      const inputs = {
        escape: capInputExpr(lowered, cap, 'closeOnEscape'),
        outsidePress: capInputExpr(lowered, cap, 'closeOnOutsidePress'),
        outsideFocus: capInputExpr(lowered, cap, 'closeOnFocusOutside'),
      };
      const at = ctx.overlayCap?.meta?.regions;
      const roles = at ? [at.trigger, at.anchor].filter((role) => role !== undefined) : [];
      const regions =
        at && roles.length ? [named('regions', partContexts(ctx, at.family, roles))] : [];
      if (cap.meta?.observation) {
        state.tree = call(name(host.support('ProtoFocusOutside')), [
          ...regions,
          named('onFocusOutside', lowered.entry(cap.callback!)),
          named('child', state.tree),
        ]);
        break;
      }
      state.tree = call(name(host.support('ProtoLayer')), [
        ...layerOpen(ctx),
        ...(ctx.overlayCap?.meta?.boundaryStack === false
          ? [named('passive', { kind: 'bool', value: true })]
          : []),
        ...Object.entries(inputs).flatMap(([input, value]) => (value ? [named(input, value)] : [])),
        ...regions,
        ...(cb
          ? [
              named('onDismiss', {
                kind: 'closure' as const,
                params: [{ name: cb.params.length ? 'reason' : '_' }],
                body: [
                  {
                    kind: 'expr' as const,
                    expr: call(
                      lowered.entry(cb.binding.id),
                      cb.params.length ? [name('reason')] : []
                    ),
                  },
                ],
              }),
            ]
          : []),
        named('child', state.tree),
      ]);
      break;
    }
  }
}

export function applyFlutterCapabilityWrappers(
  ctx: FlutterBodyContext,
  state: FlutterWrapState
): void {
  const { body } = ctx;
  // The accessible node holds the node of a focus entry, whichever was declared first.
  const wrappers = [...body.capabilities];
  const accessibleAt = wrappers.findIndex((cap) => cap.kind === 'accessible');
  const entryAt = wrappers.findIndex((cap) => cap.kind === 'focusEntry');
  if (accessibleAt >= 0 && entryAt > accessibleAt)
    wrappers.splice(accessibleAt, 0, ...wrappers.splice(entryAt, 1));
  // A modal layer covers the page, and a press or a wheel on it reaches nothing behind it.
  if (ctx.overlayCap?.meta?.modal)
    state.tree = call(name(ctx.lib.fw('Listener')), [
      named('behavior', member(name(ctx.lib.fw('HitTestBehavior')), 'opaque')),
      named('child', state.tree),
    ]);
  for (const cap of wrappers) {
    applyFlutterCapabilityWrapper(ctx, cap, state);
  }
  const mode = capInputExpr(ctx.lowered, ctx.capOf('hitParticipation'), 'mode');
  if (mode && !(mode.kind === 'string' && mode.value === 'participating'))
    state.tree = call(name(ctx.lib.fw('IgnorePointer')), [
      named('ignoring', {
        kind: 'binary',
        op: '==',
        left: mode,
        right: { kind: 'string', value: 'passthrough' },
      }),
      named('child', state.tree),
    ]);
}

export function finishFlutterViewTree(
  ctx: FlutterBodyContext,
  tree: Expr,
  root: Extract<ViewNode, { kind: 'element' }> | undefined,
  local: { readonly pressGroups: Parameters<typeof wrapFocusAndKeys>[3] }
): Expr {
  const { body, lowered, overlayCap } = ctx;
  const { admitted, fw, shrink } = ctx.lib;
  if (
    body.view.kind === 'svg' &&
    admitted.drawings.get(body.view)!.hidden &&
    ctx.capOf('accessible')
  )
    tree = call(name(fw('ExcludeSemantics')), [named('child', tree)]);
  tree = wrapFocusAndKeys(ctx, tree, root, local.pressGroups);
  // Focus, press and label of a tab belong to the one node its tab bar holds.
  if (ctx.capOf('accessible')?.meta?.role === 'tab')
    tree = call(name(fw('MergeSemantics')), [named('child', tree)]);
  tree = contextMenuInput(ctx, scrollPart(ctx, tree));
  const presence = presenceAround(ctx);
  if (presence?.meta?.path)
    tree = call(name(ctx.host.support('ProtoPresenceMove')), [named('child', tree)]);
  if (!presence)
    return overlayCap
      ? overlayWidget(
          ctx,
          capInputExpr(lowered, overlayCap, 'open') ?? { kind: 'bool', value: false },
          tree
        )
      : tree;
  return presenceWidget(ctx, presence, (there) =>
    overlayCap
      ? overlayWidget(ctx, there, tree)
      : { kind: 'cond', test: there, then: tree, else: shrink }
  );
}

/** Zero-argument generated helpers and cheap widget reads that a build evaluates many times. */
function shareableBuildExpr(e: Expr): boolean {
  if (e.kind === 'call') {
    if (e.const || e.types?.length) return false;
    if (e.fn.kind !== 'name' || e.args.length !== 0) return false;
    return /^_[A-Za-z][A-Za-z0-9_]*$/.test(e.fn.name) && e.fn.types === undefined;
  }
  if (e.kind === 'member') {
    return !e.nullAware && e.on.kind === 'name' && e.on.name === 'widget';
  }
  return e.kind === 'name' && /^_[a-z][A-Za-z0-9_]*$/.test(e.name);
}

/** Source width of a shareable expression; the node kinds are limited to names, members, and calls. */
function shareableSourceLength(e: Expr): number {
  if (e.kind === 'name') return e.name.length;
  if (e.kind === 'member') return shareableSourceLength(e.on) + 1 + e.name.length;
  if (e.kind === 'call') return shareableSourceLength(e.fn) + 2;
  return 0;
}

function exprKey(e: Expr | Arg): string {
  if ('kind' in e && e.kind === 'named') return `arg:${e.name}=${exprKey(e.value)}`;
  switch (e.kind) {
    case 'name':
      return `n:${e.name}${e.types ? `:${JSON.stringify(e.types)}` : ''}`;
    case 'member':
      return `m:${exprKey(e.on)}.${e.nullAware ? '?.' : '.'}${e.name}`;
    case 'call':
      return `c:${e.const ? 'const ' : ''}${e.types ? `<${JSON.stringify(e.types)}>` : ''}${exprKey(e.fn)}(${e.args.map(exprKey).join(',')})`;
    default:
      return JSON.stringify(e);
  }
}

/**
 * Share pure build-time reads that repeat across a widget tree. Callback bodies are left alone:
 * they run later, when widget fields and state may have changed.
 */
function shareBuildExprs(
  tree: Expr,
  buildNames: NameAllocator,
  known: ReadonlyMap<string, string> = new Map()
): { tree: Expr; decls: Stmt[] } {
  const counts = new Map<string, { expr: Expr; width: number; count: number }>();
  const visit = (e: Expr, inCallee = false): void => {
    if (!inCallee && shareableBuildExpr(e)) {
      const key = exprKey(e);
      if (!known.has(key)) {
        const found = counts.get(key);
        if (found) found.count += 1;
        else counts.set(key, { expr: e, width: shareableSourceLength(e), count: 1 });
      }
    }
    switch (e.kind) {
      case 'null':
      case 'bool':
      case 'double':
      case 'int':
      case 'string':
      case 'name':
        return;
      case 'member':
        visit(e.on);
        return;
      case 'call':
        if (e.fn.kind !== 'name') visit(e.fn);
        for (const arg of e.args) visit('kind' in arg && arg.kind === 'named' ? arg.value : arg);
        return;
      case 'unary':
      case 'postfix':
      case 'spread':
      case 'is':
      case 'as':
      case 'paren':
        visit(e.expr);
        return;
      case 'binary':
        visit(e.left);
        visit(e.right);
        return;
      case 'cond':
        visit(e.test);
        visit(e.then);
        visit(e.else);
        return;
      case 'list':
        for (const item of e.items) visit(item);
        return;
      case 'record':
        for (const item of e.items) visit(item);
        return;
      case 'cascade':
        visit(e.on);
        for (const section of e.sections) visit(section);
        return;
      case 'throw':
        visit(e.expr);
        return;
      case 'ifItem':
        visit(e.cond);
        visit(e.item);
        return;
      case 'switchExpr':
        visit(e.subject);
        for (const item of e.cases) visit(item.value);
        if (e.fallback) visit(e.fallback);
        return;
      case 'closure':
      case 'arrow':
        return;
    }
  };
  visit(tree);
  const chosen = new Map<string, string>();
  const decls: Stmt[] = [];
  const ordered = [...counts.entries()].sort(
    (a, b) => b[1].count * b[1].width - a[1].count * a[1].width
  );
  for (const [key, item] of ordered) {
    const local = buildNames.take('p');
    const saved = item.count * (item.width - local.length);
    if (saved <= item.width + local.length + 10) continue;
    chosen.set(key, local);
    decls.push({ kind: 'final', name: local, init: item.expr });
  }
  if (!chosen.size && !known.size) return { tree, decls };
  const replace = (e: Expr, inCallee = false): Expr => {
    if (!inCallee && shareableBuildExpr(e)) {
      const key = exprKey(e);
      const local = chosen.get(key) ?? known.get(key);
      if (local) return { kind: 'name', name: local };
    }
    switch (e.kind) {
      case 'null':
      case 'bool':
      case 'double':
      case 'int':
      case 'string':
      case 'name':
        return e;
      case 'member':
        return { ...e, on: replace(e.on) };
      case 'call':
        return {
          ...e,
          fn: e.fn.kind === 'name' ? e.fn : replace(e.fn),
          args: e.args.map((arg) =>
            'kind' in arg && arg.kind === 'named'
              ? { ...arg, value: replace(arg.value) }
              : (replace(arg) as Expr)
          ),
        };
      case 'unary':
      case 'postfix':
      case 'spread':
      case 'is':
      case 'as':
      case 'paren':
        return { ...e, expr: replace(e.expr) };
      case 'binary':
        return { ...e, left: replace(e.left), right: replace(e.right) };
      case 'cond':
        return { ...e, test: replace(e.test), then: replace(e.then), else: replace(e.else) };
      case 'list':
        return { ...e, items: e.items.map((item) => replace(item)) };
      case 'record':
        return { ...e, items: e.items.map((item) => replace(item)) };
      case 'cascade':
        return { ...e, on: replace(e.on), sections: e.sections.map((s) => replace(s)) };
      case 'throw':
        return { ...e, expr: replace(e.expr) };
      case 'ifItem':
        return { ...e, cond: replace(e.cond), item: replace(e.item) };
      case 'switchExpr':
        return {
          ...e,
          subject: replace(e.subject),
          cases: e.cases.map((item) => ({ ...item, value: replace(item.value) })),
          fallback: e.fallback ? replace(e.fallback) : undefined,
        };
      case 'closure':
      case 'arrow':
        return e;
    }
  };
  return { tree: replace(tree), decls };
}

export function buildFlutterBuildMethod(ctx: FlutterBodyContext, buildTree: Expr): Member {
  const { body, joined, host, lowered } = ctx;
  const { fw, contextKey, topReserved } = ctx.lib;
  // Each provider publishes a build snapshot and reads live while mounted.
  const buildStmts: Stmt[] = [];
  const buildNames = new NameAllocator([
    ...LOCAL_RESERVED,
    ...CLASS_RESERVED,
    ...topReserved,
    ...lowered.memberNames(),
  ]);
  const provided = body.provides.map((prov, idx) => {
    const snap = buildNames.take(`p${idx}`);
    const value = lowered.value(prov.fn);
    buildStmts.push({ kind: 'final', name: snap, init: value });
    return { key: contextKey(prov.key), snap, value };
  });
  let providedTree = buildTree;
  for (const { at, root: isRoot } of joined)
    if (isRoot)
      providedTree = call(name(host.support('ProtoPartScope')), [
        named('parts', name(at)),
        named('child', providedTree),
      ]);
  for (const { key, snap, value } of [...provided].reverse()) {
    providedTree = call(member(name(key), 'provideValue'), [
      named('sourceToken', name('this')),
      named('value', name(snap)),
      named('read', {
        kind: 'closure',
        body: { kind: 'cond', test: name('mounted'), then: value, else: name(snap) },
      }),
      named('child', providedTree),
    ]);
  }
  const known = new Map<string, string>();
  for (const { snap, value } of provided)
    if (shareableBuildExpr(value)) known.set(exprKey(value), snap);
  const shared = shareBuildExprs(providedTree, buildNames, known);
  buildStmts.push(...shared.decls);
  buildStmts.push({ kind: 'return', value: shared.tree });
  const build: Member = {
    kind: 'method',
    override: true,
    ret: { name: fw('Widget') },
    name: 'build',
    params: [{ name: 'context', type: { name: fw('BuildContext') } }],
    body: buildStmts,
  };
  return build;
}
