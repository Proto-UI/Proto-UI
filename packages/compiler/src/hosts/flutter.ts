/**
 * Flutter host for the native Dart lowering: a StatefulWidget whose constructor carries the
 * inputs and listeners, a State that owns the fields and behaviors, and a Handle exposing
 * projections and actions while the State is mounted. A body with fixed-instance inputs reads
 * every input from the last widget whose update it accepted.
 */
import type { ViewNode } from '../ir.ts';
import type { LoweredUnit } from '../middle.ts';
import type { Arg, Class, Expr, Library, Member, Param, Stmt, Type } from '../emit/dart-ast.ts';
import { lowerDartBody, type DartHost } from '../emit/dart-local.ts';
import {
  checkDartName,
  CLASS_RESERVED,
  OBJECT_MEMBERS,
  WIDGET_MEMBERS,
} from '../emit/dart-names.ts';
import { eventPropName } from '../emit/ts-common.ts';
import { unsupportedHostName } from '../targets/validate.ts';

const name = (n: string): Expr => ({ kind: 'name', name: n });
const member = (on: Expr, n: string): Expr => ({ kind: 'member', on, name: n });
const call = (fn: Expr, args: Arg[] = []): Expr => ({ kind: 'call', fn, args });
const named = (n: string, value: Expr) => ({ kind: 'named' as const, name: n, value });
const bin = (op: '=' | '==' | '!=', left: Expr, right: Expr): Expr => ({
  kind: 'binary',
  op,
  left,
  right,
});
/** Widgets the tree names that a component may also be called. */
const UNRESERVED = new Set(['Text', 'Row', 'Column', 'SizedBox', 'MainAxisSize']);

/** The unit as one Dart library; `support` is the import path of the Flutter support library. */
export function lowerFlutterLibrary(unit: LoweredUnit, support = 'proto_support.dart'): Library {
  const ir = unit.ir;
  const widget = ir.name,
    stateCls = `${widget}State`,
    handleCls = `${widget}Handle`;
  for (const cls of [widget, stateCls, handleCls])
    checkDartName(cls, CLASS_RESERVED, 'Reserved Dart name.', ir.source, [ir.id]);
  // A component named like a widget the tree uses reaches Flutter through a prefix.
  const prefix = [widget, stateCls, handleCls].some((n) => UNRESERVED.has(n)) ? 'widgets' : '';
  const fw = (n: string) => (prefix ? `${prefix}.${n}` : n);
  const SHRINK: Expr = {
    kind: 'call',
    const: true,
    fn: member(name(fw('SizedBox')), 'shrink'),
    args: [],
  };

  let usesSupport = false;
  const fixed = ir.props.filter((p) => p.controlMode === 'fixed-instance');
  const inputs = fixed.length ? '_inputs' : 'widget';
  const host: DartHost = {
    prop: (n, self) => member(self ? member(self, inputs) : name(inputs), n),
    repaint: () => ({
      kind: 'expr',
      expr: call(name('setState'), [{ kind: 'closure', body: [] }]),
    }),
    failure: (reason) => ({
      kind: 'call',
      const: true,
      fn: name(host.support('ProtoActionFailure')),
      args: [{ kind: 'string', value: reason }],
    }),
    completedType: (t) => ({ name: 'ProtoActionDispatch', args: [t] }),
    completed: (t, value) =>
      call(
        member(
          { kind: 'name', name: host.support('ProtoActionDispatch'), types: [t] },
          'completed'
        ),
        [value]
      ),
    support: (n) => ((usesSupport = true), n),
    alive: () => name('mounted'),
    signal: (id, value) => {
      const s = ir.signals.find((x) => x.id === id)!;
      return call(
        {
          kind: 'member',
          on: member(name('widget'), eventPropName(s.name)),
          name: 'call',
          nullAware: true,
        },
        value ? [value] : []
      );
    },
  };
  // `_state` is the Handle's own field, so no action parameter may take it.
  const lowered = lowerDartBody(
    unit,
    host,
    [widget, stateCls, handleCls, '_state'],
    fixed.length ? [inputs.slice(1)] : []
  );
  const { body, type } = lowered;
  const isTokens = (t: string) => t === 'tokens';

  // Widget: inputs and listeners in declaration order.
  const widgetFields = new Set<string>();
  const ctor: Param[] = [{ name: 'key', formal: 'super' }];
  const inits: { field: string; value: Expr }[] = [];
  const fields: Member[] = [];
  for (const p of body.props) {
    checkDartName(p.name, WIDGET_MEMBERS, 'Reserved Widget member.', p.source, [p.id]);
    widgetFields.add(p.name);
    const t = type(p.type);
    const optional = t.nullable || p.default;
    const param: Param = isTokens(p.type)
      ? { name: p.name, type: t }
      : { name: p.name, formal: 'this' };
    if (p.default) param.default = lowered.literal(p.default);
    if (!optional) param.required = true;
    ctor.push(param);
    if (isTokens(p.type))
      inits.push({
        field: p.name,
        value: {
          kind: 'call',
          fn: member({ kind: 'name', name: 'List', types: [{ name: 'String' }] }, 'unmodifiable'),
          args: [name(p.name)],
        },
      });
    fields.push({ kind: 'field', mods: 'final', type: t, name: p.name });
  }
  for (const s of body.signals) {
    const cb = eventPropName(s.name);
    checkDartName(cb, WIDGET_MEMBERS, 'Reserved Widget member.', s.source, [s.id]);
    if (widgetFields.has(cb))
      unsupportedHostName(
        'Flutter',
        s.name,
        s.source,
        `Listener ${cb} conflicts with Widget member.`,
        [s.id]
      );
    widgetFields.add(cb);
    ctor.push({ name: cb, formal: 'this' });
    const t: Type =
      s.type === 'unit'
        ? { name: fw('VoidCallback'), nullable: true }
        : { name: fw('ValueChanged'), args: [type(s.type)], nullable: true };
    fields.push({ kind: 'field', mods: 'final', type: t, name: cb });
  }
  const widgetClass: Class = {
    kind: 'class',
    name: widget,
    extends: { name: fw('StatefulWidget') },
    members: [
      { kind: 'ctor', const: !inits.length, name: widget, params: [], named: ctor, inits },
      ...(fields.length ? [undefined, ...fields] : []),
      undefined,
      {
        kind: 'method',
        override: true,
        ret: { name: fw('State'), args: [{ name: widget }] },
        name: 'createState',
        body: call(name(stateCls)),
      },
    ],
  };

  // Handle: projections, then actions, guarded by the State's lifetime.
  const seen = new Set<string>();
  const claim = (n: string, fn: string) => {
    const source = body.behaviors.find((b) => b.binding.id === fn)?.binding.source ?? body.source;
    checkDartName(n, OBJECT_MEMBERS, 'Reserved Object member.', source, [fn]);
    if (seen.has(n)) unsupportedHostName('Flutter', n, source, 'Duplicate Handle member.', [fn]);
    seen.add(n);
  };
  const state = name('_state');
  const guard: Stmt = {
    kind: 'if',
    cond: { kind: 'unary', op: '!', expr: member(state, 'mounted') },
    then: [
      {
        kind: 'expr',
        expr: {
          kind: 'throw',
          expr: call(name('StateError'), [{ kind: 'string', value: 'Disposed.' }]),
        },
      },
    ],
  };
  const handleMembers: Member[] = [];
  for (const p of body.projections) {
    claim(p.name, p.fn);
    const fn = body.behaviors.find((b) => b.binding.id === p.fn)!;
    handleMembers.push({
      kind: 'method',
      getter: true,
      ret: type(fn.binding.type),
      name: p.name,
      body: [guard, { kind: 'return', value: lowered.value(p.fn, state) }],
    });
  }
  for (const a of lowered.actions) {
    claim(a.name, body.actions.find((x) => x.name === a.name)!.fn);
    handleMembers.push({
      kind: 'method',
      ret: a.ret,
      name: a.name,
      params: a.params,
      body: [
        guard,
        {
          kind: 'return',
          value: call(
            member(state, a.member),
            a.params.map((p) => name(p.name))
          ),
        },
      ],
    });
  }
  const hasHandle = handleMembers.length > 0;

  // State: storage, behaviors and the widget tree.
  const render = (node: ViewNode, root = false): Expr => {
    if (node.kind === 'text') return call(name(fw('Text')), [lowered.value(node.value)]);
    if (node.kind !== 'element') throw new Error(`${node.kind} views are not admitted to Flutter`);
    const kids = node.children.map((child) => render(child));
    let w: Expr =
      kids.length === 0
        ? SHRINK
        : kids.length === 1
          ? kids[0]!
          : {
              kind: 'call',
              fn: name(fw(node.tag === 'div' || node.tag === 'section' ? 'Column' : 'Row')),
              args: [
                named('mainAxisSize', member(name(fw('MainAxisSize')), 'min')),
                named('children', { kind: 'list', items: kids }),
              ],
            };
    if (node.style)
      w = {
        kind: 'call',
        fn: name(host.support('TokenStyle')),
        args: [named('tokens', lowered.value(node.style)), named('child', w)],
      };
    // An activated element takes its own taps; the root's press gate announces the root's own
    // availability.
    if (node.activate) {
      const tap = lowered.entry(node.activate);
      w = call(name(fw('GestureDetector')), [
        named('behavior', member(name(fw('HitTestBehavior')), 'opaque')),
        named('onTap', gate(node.disabled, tap)),
        named('child', w),
      ]);
      w = semantics(node.tag === 'button', node.disabled, w);
    } else if (node.disabled && !root) w = semantics(node.tag === 'button', node.disabled, w);
    return w;
  };
  const gate = (disabled: string | undefined, tap: Expr): Expr =>
    disabled
      ? { kind: 'cond', test: lowered.value(disabled), then: { kind: 'null' }, else: tap }
      : tap;
  const semantics = (button: boolean, disabled: string | undefined, child: Expr): Expr =>
    call(name(fw('Semantics')), [
      named('button', { kind: 'bool', value: button }),
      ...(disabled
        ? [named('enabled', { kind: 'unary', op: '!', expr: lowered.value(disabled) } as Expr)]
        : []),
      named('child', child),
    ]);
  // Press commits run their entries in order from one tap, unless the root is disabled.
  let tree = render(ir.view, true);
  const presses = ir.connections ?? [];
  if (presses.length) {
    const root = ir.view.kind === 'element' ? ir.view : undefined;
    const entries = presses.map((c) => lowered.entry(c.fn));
    const tap: Expr =
      entries.length === 1
        ? entries[0]!
        : { kind: 'closure', body: entries.map((e) => ({ kind: 'expr', expr: call(e) })) };
    tree = call(name(fw('GestureDetector')), [
      named('behavior', member(name(fw('HitTestBehavior')), 'opaque')),
      named('onTap', gate(root?.disabled, tap)),
      named('child', tree),
    ]);
    // An activated root already announces itself.
    if (root?.tag === 'button' && !root.activate) tree = semantics(true, root.disabled, tree);
  }
  const build: Member = {
    kind: 'method',
    override: true,
    ret: { name: fw('Widget') },
    name: 'build',
    params: [{ name: 'context', type: { name: fw('BuildContext') } }],
    body: [{ kind: 'return', value: tree }],
  };
  const storage: Member[] = [];
  const initState: Stmt[] = [];
  for (const f of lowered.fields()) {
    // A literal initial value needs no lifecycle hook.
    const constant = /^(bool|double|string|list|unary)$/.test(f.init.kind);
    const mods = `${constant ? '' : 'late '}${f.written ? '' : 'final'}`.trim();
    storage.push({
      kind: 'field',
      mods,
      type: f.type,
      name: f.name,
      ...(constant ? { init: f.init } : {}),
    });
    if (!constant)
      initState.push({
        kind: 'expr',
        expr: { kind: 'binary', op: '=', left: name(f.name), right: f.init },
      });
  }
  const methods = lowered.methods();
  const stateMembers: (Member | undefined)[] = [];
  const queue = lowered.queue;
  if (queue)
    stateMembers.push({
      kind: 'field',
      mods: 'late final',
      type: queue.type,
      name: queue.name,
      init: queue.init,
    });
  if (fixed.length)
    stateMembers.push({ kind: 'field', mods: 'late', type: { name: widget }, name: inputs });
  if (hasHandle)
    stateMembers.push({
      kind: 'field',
      mods: 'late final',
      type: { name: handleCls },
      name: 'handle',
      init: call(member(name(handleCls), '_'), [name('this')]),
    });
  stateMembers.push(...storage);
  if (fixed.length)
    initState.unshift({ kind: 'expr', expr: bin('=', name(inputs), name('widget')) });
  const lifecycle = (n: string, body: Stmt[], params: Param[] = [], first = true): Member => {
    const sup: Stmt = {
      kind: 'expr',
      expr: call(
        member(name('super'), n),
        params.map((p) => name(p.name))
      ),
    };
    return {
      kind: 'method',
      override: true,
      ret: { name: 'void' },
      name: n,
      params,
      body: first ? [sup, ...body] : [...body, sup],
    };
  };
  if (initState.length) stateMembers.push(undefined, lifecycle('initState', initState));
  // A fixed input keeps the presence it was constructed with; a rejected update keeps the
  // inputs the State last accepted.
  if (fixed.length) {
    const old = name('oldWidget');
    const checks: Stmt[] = fixed.flatMap((p) => {
      if (!type(p.type).nullable) return [];
      const absent = (on: Expr) => bin('==', member(on, p.name), { kind: 'null' });
      return [
        {
          kind: 'if',
          cond: bin('!=', absent(old), absent(name('widget'))),
          then: [
            {
              kind: 'expr',
              expr: {
                kind: 'throw',
                expr: call(name('ArgumentError'), [
                  { kind: 'string', value: `Fixed input "${p.name}" cannot switch presence.` },
                ]),
              },
            },
          ],
        },
      ];
    });
    stateMembers.push(
      undefined,
      lifecycle(
        'didUpdateWidget',
        [...checks, { kind: 'expr', expr: bin('=', name(inputs), name('widget')) }],
        [{ name: 'oldWidget', type: { name: widget }, covariant: true }]
      )
    );
  }
  // Queued entries end with their owner.
  if (queue)
    stateMembers.push(
      undefined,
      lifecycle(
        'dispose',
        [{ kind: 'expr', expr: call(member(name(queue.name), 'dispose')) }],
        [],
        false
      )
    );
  for (const m of [...methods, build]) {
    if (stateMembers.length) stateMembers.push(undefined);
    stateMembers.push(m);
  }
  const decls: Class[] = [
    widgetClass,
    {
      kind: 'class',
      name: stateCls,
      extends: { name: fw('State'), args: [{ name: widget }] },
      members: stateMembers,
    },
  ];
  if (hasHandle)
    decls.push({
      kind: 'class',
      name: handleCls,
      members: [
        { kind: 'ctor', name: `${handleCls}._`, params: [{ name: '_state', formal: 'this' }] },
        undefined,
        { kind: 'field', mods: 'final', type: { name: stateCls }, name: '_state' },
        ...handleMembers.flatMap((m) => [undefined, m]),
      ],
    });
  decls.unshift(...lowered.data.decls());
  return {
    ...(lowered.casts
      ? {
          header: [
            'Preserve explicit union casts; Dart can narrow some branches more than the IR.',
            'ignore_for_file: unnecessary_cast',
          ],
        }
      : {}),
    imports: [
      { uri: 'package:flutter/widgets.dart', ...(prefix ? { as: prefix } : {}) },
      ...(usesSupport ? [{ uri: support }] : []),
    ],
    decls,
  };
}
