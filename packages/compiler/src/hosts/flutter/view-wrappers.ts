/** Flutter capability wrappers, root tree finishing, and build() method assembly. */
import { lookupDataType, type CapabilityUse, type ComponentBody, type ViewNode } from '../../ir.ts';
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
    { tab: 'tab', tablist: 'tabBar', tabpanel: 'tabPanel' }[String(staticRole)] ??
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
  if (cap.meta?.role === 'tablist' || cap.meta?.role === 'tabpanel')
    args.push(named('container', { kind: 'bool', value: true }));
  // A tab bar may only hold tabs, each in a node of its own.
  if (cap.meta?.role === 'tablist')
    args.push(named('explicitChildNodes', { kind: 'bool', value: true }));
  const keyValue = (key: string | { readonly fn: string }): Expr =>
    typeof key === 'string' ? { kind: 'string', value: key } : lowered.value(key.fn);
  // Validation refuses a node that asks for both.
  const hidden = capInputExpr(lowered, cap, 'hidden') ?? capInputExpr(lowered, cap, 'treeHidden');
  // The id is only worth printing when some part can refer to it.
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
  const regions = cap.meta?.regions;
  if (regions?.travelRole) {
    const parts = ctx.roleParts(regions.family, regions.travelRole);
    const contexts = call(member(parts, 'contexts'));
    // Only the root of the family always has the parts.
    const orphan = parts.kind === 'member' && parts.nullAware;
    args.push(
      named('travel', {
        kind: 'arrow',
        value: orphan
          ? bin('??', contexts, {
              kind: 'list',
              const: true,
              type: { name: ctx.lib.fw('BuildContext') },
              items: [],
            })
          : contexts,
      })
    );
  }
  const cb = body.behaviors.find((behavior) => behavior.binding.id === cap.callback);
  if (!cb) throw new Error(`Flutter internal error: missing axis callback ${cap.callback}.`);
  const sampleType = { name: host.support('ProtoAxisSample') };
  if (cb.params.length === 0) {
    args.push(
      named('onSample', {
        kind: 'closure',
        params: [{ name: '_', type: sampleType }],
        body: [{ kind: 'expr', expr: call(lowered.entry(cb.binding.id)) }],
      })
    );
  } else {
    const paramType = cb.params[0]!.type;
    const record = lookupDataType(ctx.lib.unit.ir.types, paramType);
    if (!record || record.kind !== 'record')
      throw new Error('Flutter internal error: axis callback parameter is not a record.');
    const payload = lowered.type(paramType);
    const value = call(
      name(payload.name),
      record.fields.map((field) => named(field.name, member(name('sample'), field.name)))
    );
    args.push(
      named('onSample', {
        kind: 'closure',
        params: [{ name: 'sample', type: sampleType }],
        body: [{ kind: 'expr', expr: call(lowered.entry(cb.binding.id), [value]) }],
      })
    );
  }
  args.push(named('child', state.tree));
  state.tree = call(name(host.support('ProtoAxis')), args);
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
      state.tree = call(name(fw('SingleChildScrollView')), [
        named(
          'scrollDirection',
          member(name(fw('Axis')), cap.mode === 'horizontal' ? 'horizontal' : 'vertical')
        ),
        named('child', state.tree),
      ]);
      break;
    case 'presence':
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
      state.tree = call(name(fw('FocusScope')), [named('child', state.tree)]);
      break;
    case 'boundary': {
      const outside = capInputExpr(lowered, cap, 'closeOnOutsidePress');
      const cb = cap.callback
        ? body.behaviors.find((behavior) => behavior.binding.id === cap.callback)
        : undefined;
      const invoke: Expr = cb
        ? {
            kind: 'closure',
            params: [{ name: '_' }],
            body: call(
              lowered.entry(cb.binding.id),
              cb.params.length ? [{ kind: 'string', value: 'outside.press' }] : []
            ),
          }
        : { kind: 'closure', params: [{ name: '_' }], body: [] };
      const passive = ctx.overlayCap?.meta?.boundaryStack === false;
      state.tree = call(name(fw('TapRegion')), [
        named(
          'onTapOutside',
          passive
            ? { kind: 'null' }
            : outside
              ? { kind: 'cond', test: outside, then: invoke, else: { kind: 'null' } }
              : invoke
        ),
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
  for (const cap of wrappers) {
    applyFlutterCapabilityWrapper(ctx, cap, state);
  }
}

export function finishFlutterViewTree(
  ctx: FlutterBodyContext,
  tree: Expr,
  root: Extract<ViewNode, { kind: 'element' }> | undefined,
  local: { readonly pressGroups: Parameters<typeof wrapFocusAndKeys>[3] }
): Expr {
  const { body, overlayCtrl } = ctx;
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
  const buildTree: Expr = overlayCtrl
    ? call(name(fw('OverlayPortal')), [
        named('controller', name(overlayCtrl)),
        named('overlayChildBuilder', { kind: 'closure', params: [{ name: '_' }], body: tree }),
        named('child', shrink),
      ])
    : tree;
  return buildTree;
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
