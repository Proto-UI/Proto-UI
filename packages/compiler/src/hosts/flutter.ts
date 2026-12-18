/**
 * Flutter host for the native Dart lowering: a StatefulWidget whose constructor carries the
 * inputs and listeners, a State that owns the fields and behaviors, and a Handle exposing
 * projections and actions while the State is mounted. A body with fixed-instance inputs reads
 * every input from the last widget whose update it accepted.
 */
import { viewNodes, type SourceSpan, type ValueType, type ViewNode } from '../ir.ts';
import { affectedObservers, type LoweredUnit } from '../middle.ts';
import { NameAllocator } from '../emit/code-writer.ts';
import type { Arg, Class, Decl, Expr, Library, Member, Param, Stmt, Type } from '../emit/dart-ast.ts';
import { lowerDartBody, type DartHost } from '../emit/dart-local.ts';
import {
  checkDartName,
  CLASS_RESERVED,
  LOCAL_RESERVED,
  OBJECT_MEMBERS,
  WIDGET_MEMBERS,
} from '../emit/dart-names.ts';
import { eventPropName } from '../emit/ts-common.ts';
import { unsupportedHostName } from '../targets/validate.ts';

const name = (n: string): Expr => ({ kind: 'name', name: n });
const member = (on: Expr, n: string, nullAware = false): Expr => ({
  kind: 'member',
  on,
  name: n,
  ...(nullAware ? { nullAware: true } : {}),
});
const call = (fn: Expr, args: Arg[] = [], types?: Type[]): Expr => ({
  kind: 'call',
  fn,
  ...(types ? { types } : {}),
  args,
});
const named = (n: string, value: Expr) => ({ kind: 'named' as const, name: n, value });
const bin = (op: Extract<Expr, { kind: 'binary' }>['op'], left: Expr, right: Expr): Expr => ({
  kind: 'binary',
  op,
  left,
  right,
});
/** Widgets the tree names that a component may also be called. */
const UNRESERVED = new Set([
  'Text',
  'Row',
  'Column',
  'SizedBox',
  'MainAxisSize',
  'WidgetsBinding',
]);

/** The unit as one Dart library; `support` is the import path of the Flutter support library. */
export function lowerFlutterLibrary(unit: LoweredUnit, support = 'proto_support.dart'): Library {
  const ir = unit.ir;
  const info = unit.bodies.get(ir.id)!;
  const widget = ir.name,
    stateCls = `${widget}State`,
    handleCls = `${widget}Handle`;
  const claimed = new Map<string, string>();
  const claimTop = (n: string, owner: string, source: SourceSpan, ids: string[]) => {
    checkDartName(n, CLASS_RESERVED, 'Reserved Dart name.', source, ids);
    if (claimed.has(n))
      unsupportedHostName(
        'Flutter',
        n,
        source,
        `${claimed.get(n)!} already uses this top-level Dart name.`,
        ids
      );
    claimed.set(n, owner);
  };
  claimTop(widget, 'Component', ir.source, [ir.id]);
  claimTop(stateCls, `State of ${widget}`, ir.source, [ir.id]);
  claimTop(handleCls, `Handle of ${widget}`, ir.source, [ir.id]);
  for (const key of ir.keys)
    if (key.exportName)
      claimTop(key.exportName, 'Context key', key.binding.source, [key.binding.id]);

  // Allocate nominal Context marker classes and key constants up front so locals cannot shadow them.
  const topNames = new NameAllocator([...CLASS_RESERVED, ...claimed.keys()]);
  const referencedKeys = new Set([
    ...ir.consumes.map((c) => c.key),
    ...ir.provides.map((p) => p.key),
  ]);
  const contextKeys: {
    id: string;
    marker: string;
    constName: string;
    debugName: string;
    type: ValueType;
  }[] = [];
  const contextKeyName = new Map<string, string>();
  ir.keys.forEach((key, idx) => {
    if (!key.exportName && !referencedKeys.has(key.binding.id)) return;
    const marker = key.exportName
      ? topNames.take(`${widget}Context${idx}`)
      : `_${topNames.take(`ContextMarker${idx}`)}`;
    const constName = key.exportName ?? `_${topNames.take(`contextKey${idx}`)}`;
    contextKeyName.set(key.binding.id, constName);
    contextKeys.push({
      id: key.binding.id,
      marker,
      constName,
      debugName: key.debugName,
      type: key.binding.type,
    });
  });

  // A component or exported key named like a widget the tree uses reaches Flutter through a prefix.
  const prefix = [...claimed.keys()].some((n) => UNRESERVED.has(n))
    ? topNames.take('widgets')
    : '';
  const fw = (n: string) => (prefix ? `${prefix}.${n}` : n);
  const SHRINK: Expr = {
    kind: 'call',
    const: true,
    fn: member(name(fw('SizedBox')), 'shrink'),
    args: [],
  };

  const inputObservers = affectedObservers(info.observers, info.inputPublication.bindings);
  const watchedInputs = [...new Set(inputObservers.flatMap((observer) => observer.watched))];
  const dynamicControlled = info.inputPublication.controlled;
  const hasCreated = ir.created.length > 0;
  const hasViewEpoch = (ir.unmounted?.length ?? 0) > 0;
  const featureDispatcher =
    watchedInputs.length > 0 || info.observers.observers.length > 0 || hasViewEpoch;
  const hasDispatcher =
    info.serialized &&
    (ir.actions.length > 0 || info.emittedSignals.size > 0 || featureDispatcher || hasViewEpoch);
  const featureFormatting = featureDispatcher || (dynamicControlled.length > 0 && hasDispatcher);
  const hasRenderedCommit = [...info.behaviors.values()].some((facts) =>
    [...facts.publishedFields].some((id) => info.renderReads.has(id))
  );
  const needsRetiring =
    (featureDispatcher || dynamicControlled.length > 0 || hasCreated || hasViewEpoch) &&
    (ir.actions.length > 0 || hasRenderedCommit);

  const priv = new NameAllocator([]);
  const hostPriv: string[] = [];
  const takePriv = (hint: string) => {
    const value = `_${priv.take(hint)}`;
    hostPriv.push(value);
    return value;
  };
  const dispatcher = hasDispatcher ? takePriv('actions') : '';
  const retiring = needsRetiring ? takePriv('viewRetiring') : '';
  const observersReady = watchedInputs.length ? takePriv('observersReady') : '';
  const observerCache = new Map(watchedInputs.map((id) => [id, takePriv('observed')]));
  const observeInputs = watchedInputs.length ? takePriv('observeInputs') : '';
  const createdFlag = hasCreated ? takePriv('created') : '';
  const viewKey = hasViewEpoch ? takePriv('viewKey') : '';
  const viewMounted = hasViewEpoch ? takePriv('viewMounted') : '';
  const beginView = hasViewEpoch ? takePriv('beginView') : '';
  const endView = hasViewEpoch ? takePriv('endView') : '';

  let usesSupport = false;
  let usedRetiring = Boolean(retiring && ir.actions.length > 0);
  const fixed = ir.props.filter((p) => p.controlMode === 'fixed-instance');
  const inputs = fixed.length ? '_inputs' : 'widget';
  const host: DartHost = {
    ...(dispatcher ? { dispatcher } : {}),
    serialize: hasDispatcher,
    ...(featureFormatting ? { transactional: true } : {}),
    prop: (n, self) => member(self ? member(self, inputs) : name(inputs), n),
    repaint: () => {
      const setState: Stmt = {
        kind: 'expr',
        expr: call(name('setState'), [{ kind: 'closure', body: [] }]),
      };
      if (!retiring) return setState;
      usedRetiring = true;
      return {
        kind: 'if',
        cond: { kind: 'unary', op: '!', expr: name(retiring) },
        then: [setState],
      };
    },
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
    ...(dispatcher
      ? {
          dispatch: (ret: Type, body: Stmt[]) =>
            call(member(name(dispatcher), 'run'), [{ kind: 'closure', body }], [ret]),
        }
      : {}),
    emit: (signal, value) => {
      if (!dispatcher)
        throw new Error('committed signal effect requires a Flutter action dispatcher');
      const invokeSignal = call(
        member(member(name('widget'), eventPropName(signal)), 'call', true),
        value ? [value] : []
      );
      return {
        kind: 'expr',
        expr: call(member(name(dispatcher), 'effect'), [
          { kind: 'closure', body: [{ kind: 'expr', expr: invokeSignal }] },
        ]),
      };
    },
    observerBaseline: (watched, value) => {
      const cache = observerCache.get(watched);
      return cache ? { kind: 'expr', expr: bin('=', name(cache), value) } : undefined;
    },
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
  const topReserved = [
    ...claimed.keys(),
    ...(prefix ? [prefix] : []),
    ...contextKeys.flatMap((k) => [k.marker, k.constName]),
  ];
  const lowered = lowerDartBody(
    unit,
    host,
    [
      ...topReserved,
      '_state',
      ...hostPriv,
    ],
    fixed.length
      ? [inputs.slice(1), ...hostPriv.map((memberName) => memberName.slice(1))]
      : hostPriv.map((memberName) => memberName.slice(1))
  );
  const { body, type } = lowered;
  const isTokens = (t: string) => t === 'tokens';

  // Nominal Context keys: marker classes and top-level ProtoContextKey constants.
  const contextDecls: Decl[] = [];
  for (const key of contextKeys) {
    contextDecls.push(
      {
        kind: 'class',
        mods: 'final',
        name: key.marker,
        members: [{ kind: 'ctor', const: true, name: `${key.marker}._`, params: [] }],
      },
      {
        kind: 'const',
        name: key.constName,
        init: call(
          {
            kind: 'name',
            name: host.support('ProtoContextKey'),
            types: [{ name: key.marker }, type(key.type)],
          },
          [{ kind: 'string', value: key.debugName }, name(lowered.sameHelper(key.type))]
        ),
      }
    );
  }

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
  const slotNode = [...viewNodes(body.view)].find((n) => n.kind === 'slot');
  if (slotNode) {
    if (widgetFields.has('child'))
      unsupportedHostName(
        'Flutter',
        'child',
        slotNode.source,
        'Slot child conflicts with Widget member.',
        [body.id]
      );
    widgetFields.add('child');
    ctor.push({ name: 'child', formal: 'this' });
    fields.push({
      kind: 'field',
      mods: 'final',
      type: { name: fw('Widget'), nullable: true },
      name: 'child',
    });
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
  const actionGuard: Stmt = retiring
    ? {
        kind: 'if',
        cond: bin(
          '||',
          { kind: 'unary', op: '!', expr: member(state, 'mounted') },
          member(state, retiring)
        ),
        then: [guard.then[0]!],
      }
    : guard;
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
        actionGuard,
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
    if (node.kind === 'slot')
      return { kind: 'binary', op: '??', left: member(name('widget'), 'child'), right: SHRINK };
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
  const buildTree: Expr = hasViewEpoch
    ? call(name(host.support('ProtoViewEpoch')), [
        named('key', name(viewKey)),
        named('onMounted', name(beginView)),
        named('onUnmounted', name(endView)),
        named('child', tree),
      ])
    : tree;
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
    return { key: contextKeyName.get(prov.key)!, snap, value };
  });
  let providedTree = buildTree;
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
  buildStmts.push({ kind: 'return', value: providedTree });
  const build: Member = {
    kind: 'method',
    override: true,
    ret: { name: fw('Widget') },
    name: 'build',
    params: [{ name: 'context', type: { name: fw('BuildContext') } }],
    body: buildStmts,
  };
  const storage: Member[] = [];
  const fieldInits: Stmt[] = [];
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
      fieldInits.push({
        kind: 'expr',
        expr: { kind: 'binary', op: '=', left: name(f.name), right: f.init },
      });
  }
  const hostLocals = () =>
    new NameAllocator([
      ...LOCAL_RESERVED,
      ...CLASS_RESERVED,
      widget,
      stateCls,
      handleCls,
      ...(prefix ? [prefix] : []),
      ...topReserved,
      ...hostPriv,
      ...lowered.memberNames(),
    ]);
  const cleanupStmts = (
    operations: readonly Stmt[],
    errorsName: string,
    errorName: string,
    stackName: string
  ): Stmt[] =>
    operations.map((operation) => ({
      kind: 'try',
      body: [operation],
      error: errorName,
      stack: stackName,
      catchBody: [
        {
          kind: 'expr',
          expr: call(member(name(errorsName), 'add'), [
            call(name(fw('FlutterErrorDetails')), [
              named('exception', name(errorName)),
              named('stack', name(stackName)),
              named('library', { kind: 'string', value: 'proto_ui' }),
            ]),
          ]),
        },
      ],
    }));
  const reportCleanup = (errorsName: string, errorName: string): Stmt => ({
    kind: 'forIn',
    name: errorName,
    iterable: name(errorsName),
    body: [
      { kind: 'expr', expr: call(member(name(fw('FlutterError')), 'reportError'), [name(errorName)]) },
    ],
  });
  const depStmts: Stmt[] = [];
  if (observeInputs) depStmts.push({ kind: 'expr', expr: call(name(observeInputs)) });
  if (hasCreated)
    depStmts.push({
      kind: 'if',
      cond: { kind: 'unary', op: '!', expr: name(createdFlag) },
      then: [
        { kind: 'expr', expr: bin('=', name(createdFlag), { kind: 'bool', value: true }) },
        {
          kind: 'expr',
          expr: call(
            member(member(name(fw('WidgetsBinding')), 'instance'), 'addPostFrameCallback'),
            [
              {
                kind: 'closure',
                params: [{ name: '_' }],
                body: [
                  {
                    kind: 'if',
                    cond: name('mounted'),
                    then: (ir.created ?? []).map((fnId) => ({
                      kind: 'expr',
                      expr: lowered.actionCall(fnId),
                    })),
                  },
                ],
              },
            ]
          ),
        },
      ],
    });
  const oldWidgetName = widget === 'oldWidget' ? 'previousWidget' : 'oldWidget';
  const updateStmts: Stmt[] = [];
  for (const pair of dynamicControlled) {
    const prop = body.props.find((entry) => entry.id === pair.prop)!;
    const nextProp = member(name('widget'), prop.name);
    const previousProp = member(name(oldWidgetName), prop.name);
    updateStmts.push({
      kind: 'if',
      cond: bin('&&', bin('!=', nextProp, { kind: 'null' }), {
        kind: 'unary',
        op: '!',
        expr: call(name(lowered.sameHelper(prop.type)), [nextProp, previousProp]),
      }),
      then: [
        {
          kind: 'expr',
          expr: bin('=', name(lowered.fieldName(pair.local)), {
            kind: 'postfix',
            op: '!',
            expr: nextProp,
          }),
        },
      ],
    });
  }
  if (observeInputs) updateStmts.push({ kind: 'expr', expr: call(name(observeInputs)) });
  const endViewMethod: Member | undefined = hasViewEpoch
    ? (() => {
        const endNames = hostLocals();
        const parentErrors = endNames.take('parentErrors');
        const errors = endNames.take('errors');
        const error = endNames.take('error');
        const stack = endNames.take('stack');
        return {
          kind: 'method',
          ret: { name: 'void' },
          name: endView,
          optionalParams: [
            {
              name: parentErrors,
              type: { name: 'List', args: [{ name: fw('FlutterErrorDetails') }], nullable: true },
            },
          ],
          body: [
            { kind: 'if', cond: { kind: 'unary', op: '!', expr: name(viewMounted) }, then: [{ kind: 'return' }] },
            { kind: 'expr', expr: bin('=', name(viewMounted), { kind: 'bool', value: false }) },
            {
              kind: 'final',
              name: errors,
              init: bin('??', name(parentErrors), {
                kind: 'list',
                type: { name: fw('FlutterErrorDetails') },
                items: [],
              }),
            },
            ...cleanupStmts(
              (ir.unmounted ?? []).map((fnId) => ({
                kind: 'expr',
                expr: lowered.actionCall(fnId),
              })),
              errors,
              error,
              stack
            ),
            {
              kind: 'if',
              cond: bin('==', name(parentErrors), { kind: 'null' }),
              then: [reportCleanup(errors, error)],
            },
          ],
        };
      })()
    : undefined;
  const observerMethod: Member | undefined = observeInputs
    ? (() => {
        const observerNames = hostLocals();
        const nextLocals = new Map<string, string>();
        const runBody: Stmt[] = [];
        for (const id of observerCache.keys()) {
          const local = observerNames.take('next');
          nextLocals.set(id, local);
          runBody.push({ kind: 'final', name: local, init: lowered.value(id) });
        }
        const checks = inputObservers.map((observer) => {
          const changed = observerNames.take('changed');
          const expressions = observer.watched.map((id): Expr => {
            const watchedType = body.behaviors.find((behavior) => behavior.binding.id === id)!.binding.type;
            return {
              kind: 'unary',
              op: '!',
              expr: call(name(lowered.sameHelper(watchedType)), [
                name(observerCache.get(id)!),
                name(nextLocals.get(id)!),
              ]),
            };
          });
          runBody.push({
            kind: 'final',
            name: changed,
            init: expressions.slice(1).reduce((acc, expression) => bin('||', acc, expression), expressions[0]!),
          });
          return { changed, fn: observer.fn };
        });
        for (const [id, cache] of observerCache)
          runBody.push({ kind: 'expr', expr: bin('=', name(cache), name(nextLocals.get(id)!)) });
        for (const { changed, fn } of checks)
          runBody.push({
            kind: 'if',
            cond: name(changed),
            then: [{ kind: 'expr', expr: lowered.actionCall(fn) }],
          });
        return {
          kind: 'method',
          ret: { name: 'void' },
          name: observeInputs,
          body: [
            {
              kind: 'if',
              cond: { kind: 'unary', op: '!', expr: name(observersReady) },
              then: [
                ...[...observerCache].map(
                  ([id, cache]): Stmt => ({
                    kind: 'expr',
                    expr: bin('=', name(cache), lowered.value(id)),
                  })
                ),
                { kind: 'expr', expr: bin('=', name(observersReady), { kind: 'bool', value: true }) },
                { kind: 'return' },
              ],
            },
            {
              kind: 'expr',
              expr: call(
                member(name(dispatcher), 'run'),
                [{ kind: 'closure', body: runBody }],
                [{ name: 'void' }]
              ),
            },
          ],
        };
      })()
    : undefined;
  // Every created/unmounted/observer action call and context read is lowered above, before
  // the method list and context read flags are snapshotted.
  const methods = lowered.methods();
  const contextFields: Member[] = [];
  const contextInits: Stmt[] = [];
  const contextDeps: Stmt[] = [];
  for (const c of lowered.contexts()) {
    const keyConst = contextKeyName.get(c.key)!;
    const origin: Expr = { kind: 'string', value: `${widget}.${c.name}` };
    const readOnce = call(member(name(keyConst), 'readOnce'), [name('context'), origin]);
    const depend = call(member(name(keyConst), 'depend'), [name('context'), origin]);
    if (c.read) {
      contextFields.push({
        kind: 'field',
        mods: 'late',
        type: { name: host.support('ProtoContextSource'), args: [c.type] },
        name: c.member,
      });
      contextInits.push({
        kind: 'expr',
        expr: { kind: 'binary', op: '=', left: name(c.member), right: readOnce },
      });
      contextDeps.push({
        kind: 'expr',
        expr: { kind: 'binary', op: '=', left: name(c.member), right: depend },
      });
    } else {
      contextInits.push({ kind: 'expr', expr: readOnce });
      contextDeps.push({ kind: 'expr', expr: depend });
    }
  }
  const initState = [...contextInits, ...fieldInits];
  const stateMembers: (Member | undefined)[] = [];
  const queue = lowered.queue;
  if (dispatcher)
    stateMembers.push({
      kind: 'field',
      mods: 'late final',
      ...(featureFormatting ? {} : { type: { name: host.support('ProtoActionDispatcher') } }),
      name: dispatcher,
      init: call(name(host.support('ProtoActionDispatcher')), [
        { kind: 'arrow', value: name('mounted') },
      ]),
    });
  if (retiring)
    stateMembers.push({
      kind: 'field',
      mods: '',
      type: { name: 'bool' },
      name: retiring,
      init: { kind: 'bool', value: false },
    });
  if (observersReady) {
    stateMembers.push({
      kind: 'field',
      mods: '',
      type: { name: 'bool' },
      name: observersReady,
      init: { kind: 'bool', value: false },
    });
    for (const [id, cache] of observerCache) {
      const watchedType = body.behaviors.find((behavior) => behavior.binding.id === id)!.binding.type;
      stateMembers.push({ kind: 'field', mods: 'late', type: type(watchedType), name: cache });
    }
  }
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
  if (createdFlag)
    stateMembers.push({
      kind: 'field',
      mods: '',
      type: { name: 'bool' },
      name: createdFlag,
      init: { kind: 'bool', value: false },
    });
  stateMembers.push(...contextFields, ...storage);
  if (hasViewEpoch) {
    stateMembers.push(
      {
        kind: 'field',
        mods: 'final',
        type: { name: fw('GlobalKey') },
        name: viewKey,
        init: call(name(fw('GlobalKey'))),
      },
      {
        kind: 'field',
        mods: '',
        type: { name: 'bool' },
        name: viewMounted,
        init: { kind: 'bool', value: false },
      }
    );
  }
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
  if (initState.length) {
    if (stateMembers.length) stateMembers.push(undefined);
    stateMembers.push(lifecycle('initState', initState));
  }
  if (contextDeps.length || depStmts.length) {
    if (stateMembers.length) stateMembers.push(undefined);
    stateMembers.push({
      kind: 'method',
      override: true,
      ret: { name: 'void' },
      name: 'didChangeDependencies',
      body: [
        { kind: 'expr', expr: call(member(name('super'), 'didChangeDependencies')) },
        ...contextDeps,
        ...depStmts,
      ],
    });
  }
  // A fixed input keeps the presence it was constructed with; a rejected update keeps the
  // inputs the State last accepted.
  if (fixed.length || updateStmts.length) {
    const old = name(oldWidgetName);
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
    const lifecycleBody: Stmt[] = [...checks];
    if (fixed.length)
      lifecycleBody.push({ kind: 'expr', expr: bin('=', name(inputs), name('widget')) });
    lifecycleBody.push(...updateStmts);
    stateMembers.push(
      undefined,
      lifecycle(
        'didUpdateWidget',
        lifecycleBody,
        [{ name: oldWidgetName, type: { name: widget }, covariant: true }]
      )
    );
  }
  const hostMethods: Member[] = [];
  if (hasViewEpoch) {
    hostMethods.push({
      kind: 'method',
      ret: { name: 'void' },
      name: beginView,
      body: [
        {
          kind: 'if',
          cond: retiring
            ? bin('||', { kind: 'unary', op: '!', expr: name('mounted') }, name(retiring))
            : { kind: 'unary', op: '!', expr: name('mounted') },
          then: [{ kind: 'return' }],
        },
        { kind: 'if', cond: name(viewMounted), then: [{ kind: 'return' }] },
        { kind: 'expr', expr: bin('=', name(viewMounted), { kind: 'bool', value: true }) },
      ],
    });
    hostMethods.push(endViewMethod!);
  }
  if (observerMethod) hostMethods.push(observerMethod);
  const disposeNames = hostLocals();
  const disposeErrors = disposeNames.take('errors');
  const disposeError = disposeNames.take('error');
  const disposeStack = disposeNames.take('stack');
  if (retiring || hasViewEpoch) {
    const disposeOps: Stmt[] = [
      ...(retiring
        ? [
            {
              kind: 'expr' as const,
              expr: bin('=', name(retiring), { kind: 'bool', value: true }),
            },
          ]
        : []),
      ...(hasViewEpoch
        ? [{ kind: 'expr' as const, expr: call(name(endView), [name(disposeErrors)]) }]
        : []),
      ...(queue
        ? [{ kind: 'expr' as const, expr: call(member(name(queue.name), 'dispose')) }]
        : []),
      { kind: 'expr', expr: call(member(name('super'), 'dispose')) },
    ];
    stateMembers.push(undefined, {
      kind: 'method',
      override: true,
      ret: { name: 'void' },
      name: 'dispose',
      body: [
        {
          kind: 'final',
          name: disposeErrors,
          init: { kind: 'list', type: { name: fw('FlutterErrorDetails') }, items: [] },
        },
        ...cleanupStmts(disposeOps, disposeErrors, disposeError, disposeStack),
        reportCleanup(disposeErrors, disposeError),
      ],
    });
  } else if (queue) {
    stateMembers.push(
      undefined,
      lifecycle(
        'dispose',
        [{ kind: 'expr', expr: call(member(name(queue.name), 'dispose')) }],
        [],
        false
      )
    );
  }
  for (const m of [...hostMethods, ...methods, build]) {
    if (stateMembers.length) stateMembers.push(undefined);
    stateMembers.push(m);
  }
  const decls: Decl[] = [
    ...contextDecls,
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
