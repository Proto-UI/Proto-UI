/**
 * Flutter host for the native Dart lowering: a StatefulWidget whose constructor carries the
 * inputs and listeners, a State that owns the fields and behaviors, and a Handle exposing
 * projections and actions while the State is mounted. A body with fixed-instance inputs reads
 * every input from the last widget whose update it accepted.
 */
import {
  capabilityOf,
  componentBodies,
  viewNodes,
  type CapabilityKind,
  type CapabilityUse,
  type ComponentBody,
  type EventConnection,
  type SourceSpan,
  type ValueType,
  type ViewNode,
} from '../ir.ts';
import { affectedObservers, type LoweredUnit } from '../middle.ts';
import { NameAllocator } from '../emit/names.ts';
import type {
  Arg,
  Class,
  Decl,
  Expr,
  Library,
  Member,
  Param,
  Stmt,
  Type,
} from '../emit/dart-ast.ts';
import { createDartData, lowerDartBody, type DartHost } from '../emit/dart-local.ts';
import {
  checkDartName,
  CLASS_RESERVED,
  dartMemberName,
  LOCAL_RESERVED,
  OBJECT_MEMBERS,
  WIDGET_MEMBERS,
} from '../emit/dart-names.ts';
import { eventPropName } from '../targets/host-props.ts';
import {
  associationsField,
  associationsParam,
  guardedActivation,
  presentControlLabel,
} from './flutter-control-label.ts';
import { checkFlutterTopology, type FlutterAdmission } from '../targets/flutter-admission.ts';
import { unsupportedHostName } from '../targets/validate.ts';
import type { SharedModules } from '../shared-declarations.ts';
import {
  camelCase,
  checkHiddenTypes,
  contextKeyDecls,
  flutterDeclarations,
} from './flutter-parts.ts';
import { FLUTTER_SVG_NAMES, lowerFlutterSvg } from './flutter-svg.ts';

const EMPTY_ADMISSION: FlutterAdmission = {
  claimed: new Set(),
  externBindings: new Map(),
  drawings: new Map(),
};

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
const UNRESERVED = new Set(['Text', 'Row', 'Column', 'SizedBox', 'MainAxisSize', 'WidgetsBinding']);

/** The unit as one Dart library; `support` is the import path of the Flutter support library. */
export function lowerFlutterLibrary(
  unit: LoweredUnit,
  admitted: FlutterAdmission = EMPTY_ADMISSION,
  support = 'proto_support.dart',
  shared: SharedModules = new Map()
): Library {
  const ir = unit.ir;
  const allBodies = componentBodies(ir);
  const bodiesById = new Map(allBodies.map((body) => [body.id, body]));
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
  for (const body of allBodies) {
    claimTop(body.name, 'Component', body.source, [body.id]);
    claimTop(`${body.name}State`, `State of ${body.name}`, body.source, [body.id]);
    claimTop(`${body.name}Handle`, `Handle of ${body.name}`, body.source, [body.id]);
    checkFlutterTopology(body);
  }
  for (const key of ir.keys)
    if (key.exportName && !shared.has(key.binding.id))
      claimTop(key.exportName, 'Context key', key.binding.source, [key.binding.id]);

  // Allocate nominal Context marker classes and key constants up front so locals cannot shadow them.
  const topNames = new NameAllocator([...CLASS_RESERVED, ...claimed.keys()]);
  const referencedKeys = new Set(
    allBodies.flatMap((body) => [
      ...body.consumes.map((c) => c.key),
      ...body.provides.map((p) => p.key),
    ])
  );
  const contextKeys: {
    id: string;
    marker: string;
    constName: string;
    debugName: string;
    type: ValueType;
  }[] = [];
  const contextKeyName = new Map<string, string>();
  ir.keys.forEach((key, idx) => {
    if (shared.has(key.binding.id)) return;
    if (!key.exportName && !referencedKeys.has(key.binding.id)) return;
    const marker = key.exportName
      ? topNames.take(`${ir.name}Context${idx}`)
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
  const spelled = new Set([...UNRESERVED, ...(admitted.drawings.size ? FLUTTER_SVG_NAMES : [])]);
  const prefix = [...claimed.keys()].some((n) => spelled.has(n)) ? topNames.take('widgets') : '';
  const fw = (n: string) => (prefix ? `${prefix}.${n}` : n);
  const SHRINK: Expr = {
    kind: 'call',
    const: true,
    fn: member(name(fw('SizedBox')), 'shrink'),
    args: [],
  };

  // Allocate extern import prefixes on topNames so locals and data classes cannot shadow them.
  const externNames = new Map<string, Expr>();
  const externImports = new Map<string, string>();
  for (const [id, binding] of admitted.externBindings) {
    let extPrefix = externImports.get(binding.import);
    if (!extPrefix) {
      extPrefix = topNames.take(`extern${externImports.size}`);
      externImports.set(binding.import, extPrefix);
    }
    externNames.set(id, member(name(extPrefix), binding.name));
  }

  const hasAnyFallback = allBodies.some((body) => body.props.some((p) => p.empty === 'fallback'));
  const omittedSentinelType = hasAnyFallback ? topNames.take('PuiOmitted') : '';
  const omittedSentinel = hasAnyFallback ? `_${topNames.take('puiOmitted')}` : '';
  let usesSupport = false;
  let usesMaterial = false;
  let usesServices = false;
  let usesGestures = false;
  let usesSemantics = false;
  let emitsCasts = false;
  const useSupport = (n: string) => ((usesSupport = true), n);
  const declarations = flutterDeclarations(unit, shared, topNames, useSupport);
  const contextKey = (id: string) => declarations.key(id) ?? contextKeyName.get(id)!;
  const topReserved = [
    ...claimed.keys(),
    ...(prefix ? [prefix] : []),
    ...(omittedSentinelType ? [omittedSentinelType] : []),
    ...(omittedSentinel ? [omittedSentinel] : []),
    ...contextKeys.flatMap((k) => [k.marker, k.constName]),
    ...externImports.values(),
    ...declarations.names,
  ];
  const sharedData = createDartData(ir, topReserved, useSupport, declarations.types);

  const lowerBody = (body: ComponentBody): Decl[] => {
    const painters: Class[] = [];
    const info = unit.bodies.get(body.id)!;
    const widget = body.name,
      stateCls = `${widget}State`,
      handleCls = `${widget}Handle`;
    const capOf = <K extends CapabilityKind>(kind: K) => capabilityOf(body.capabilities, kind);
    const textCap = capOf('text-control');
    const focusCap = capOf('focus');
    const overlayCap = capOf('overlay');
    const prefCap = capOf('preferences');
    const focusCommand =
      typeof focusCap?.meta?.command === 'string' ? focusCap.meta.command : undefined;
    const focusPublish =
      typeof focusCap?.meta?.publish === 'string' ? focusCap.meta.publish : undefined;
    const prefPublish =
      prefCap && typeof prefCap.meta?.publish === 'string' && Array.isArray(prefCap.meta.items)
        ? {
            fn: prefCap.meta.publish,
            keys: (prefCap.meta.items as { key?: string }[])
              .map((item) => item.key ?? '')
              .filter(Boolean),
          }
        : undefined;
    const hasHandle = body.projections.length + body.actions.length > 0 || Boolean(focusCommand);
    /** What other parts see. A handle refuses every call after disposal. */
    const partSelf = (): Expr => name(hasHandle ? 'handle' : 'this');
    const allConnections = body.connections ?? [];
    const localConnections = allConnections.filter((conn) => !conn.scope);
    const globalConnections = allConnections.filter((conn) => conn.scope === 'global');
    const keyDown = localConnections.filter((conn) => conn.event === 'key.down');
    const keyUp = localConnections.filter((conn) => conn.event === 'key.up');
    const pointerGlobals = globalConnections.filter((conn) => conn.event.startsWith('pointer.'));
    const keyGlobals = globalConnections.filter((conn) => conn.event.startsWith('key.'));
    if (textCap) usesMaterial = true;
    if (keyDown.length || keyUp.length || keyGlobals.length) usesServices = true;
    if (pointerGlobals.length) usesGestures = true;

    const inputObservers = affectedObservers(info.observers, info.inputPublication.bindings);
    const watchedInputs = [...new Set(inputObservers.flatMap((observer) => observer.watched))];
    const dynamicControlled = info.inputPublication.controlled;
    const reachedTasks = body.tasks.filter((task) => info.reachedBehaviors.has(task.fn));
    const viewTasks = reachedTasks.filter((task) => task.lifetime === 'view');
    const hasCreated = body.created.length > 0;
    const hasViewEpoch =
      (body.unmounted?.length ?? 0) > 0 || globalConnections.length > 0 || viewTasks.length > 0;
    const featureDispatcher =
      watchedInputs.length > 0 ||
      info.observers.observers.length > 0 ||
      hasViewEpoch ||
      reachedTasks.length > 0;
    // A committed effect needs the dispatcher. So does an entry that a host callback can re-enter.
    const hasDispatcher =
      reachedTasks.length > 0 ||
      info.commitsEffects ||
      (info.serialized &&
        (body.actions.length > 0 ||
          featureDispatcher ||
          Boolean(focusPublish) ||
          Boolean(prefPublish)));
    const featureFormatting = featureDispatcher || (dynamicControlled.length > 0 && hasDispatcher);
    const hasRenderedCommit = [...info.behaviors.values()].some((facts) =>
      [...facts.publishedFields].some((id) => info.renderReads.has(id))
    );
    const needsRetiring =
      (featureDispatcher ||
        dynamicControlled.length > 0 ||
        hasCreated ||
        hasViewEpoch ||
        Boolean(focusCommand) ||
        Boolean(textCap) ||
        Boolean(focusCap)) &&
      (body.actions.length > 0 ||
        Boolean(focusCommand) ||
        globalConnections.length > 0 ||
        hasRenderedCommit);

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
    const globalPointer = pointerGlobals.length ? takePriv('globalPointer') : '';
    const globalKey = keyGlobals.length ? takePriv('globalKey') : '';
    const globalViewId = globalPointer ? takePriv('inputViewId') : '';
    const globalAttached = globalConnections.length ? takePriv('inputsAttached') : '';
    const detachInputs = globalConnections.length ? takePriv('detachInputs') : '';
    const overlayCtrl = overlayCap ? takePriv('overlayCtrl') : '';
    const textCtrl = textCap ? takePriv('textCtrl') : '';
    const focusNode = focusCap ? takePriv('focusNode') : '';
    const roving = capOf('focusRoving') ? takePriv('roving') : '';
    const entryCap = capOf('focusEntry');
    const entryNode =
      entryCap?.policies?.fallback !== 'none' && entryCap?.policies?.strategy === 'descendant-first'
        ? takePriv('entryNode')
        : '';
    const syncFocus = focusPublish ? takePriv('syncFocus') : '';
    const highlightChanged = syncFocus ? takePriv('highlightChanged') : '';
    // A part joins its family when some component can look it up, or when it looks parts up itself.
    const joined = body.capabilities.flatMap((cap) => {
      if (cap.kind !== 'anatomy' || !cap.meta?.role) return [];
      const { family: id, role, subscriptions = [] } = cap.meta;
      const reads =
        subscriptions.length > 0 ||
        capOf('accessible')?.meta?.relations?.some(
          ({ target }) => typeof target === 'object' && 'kind' in target && target.family === id
        ) ||
        [...info.behaviors.values()].some((facts) => facts.capOps.has(`anatomy:${id}`));
      const owns = role === 'root' && Boolean(unit.readRoles.get(id)?.size);
      if (!reads && !owns && !declarations.registers(id, role)) return [];
      const family = declarations.family(id)!;
      const at = takePriv(camelCase(family.ir.debugName));
      return [
        { id, family, role: family.roles.get(role)!, root: role === 'root', at, subscriptions },
      ];
    });
    const familyOf = (id: string) => joined.find((item) => item.id === id)!;
    /** The live parts of one role, if this component has a root. */
    const roleParts = (id: string, role: string): Expr => {
      const { at, root, family } = familyOf(id);
      return member(
        root ? name(at) : member(name(at), 'maybeParts'),
        family.roles.get(role)!.member,
        !root
      );
    };
    // As on the web, a relation that replaces drops every other one, and the last of those wins.
    const allControls = (capOf('accessible')?.meta?.relations ?? []).flatMap(({ target, mode }) =>
      typeof target === 'object' && 'kind' in target ? [{ target, mode }] : []
    );
    const replacing = allControls.findLast(({ mode }) => mode === 'replace');
    const controls = replacing ? [replacing] : allControls;
    const controlsField = controls.length ? takePriv('controls') : '';
    let controlTargets: Expr | undefined;
    let shownPart: { family: string; key: Expr } | undefined;
    const taskGroups = new Map(reachedTasks.map((task) => [task.fn, takePriv('tasks')]));

    const fixed = body.props.filter((p) => p.controlMode === 'fixed-instance');
    const fallbackProps = body.props.filter((p) => p.empty === 'fallback');
    const fallbackFields = new Map(fallbackProps.map((p) => [p.name, takePriv(`prop_${p.name}`)]));
    const fallbackResolvers = new Map(
      fallbackProps.map((p) => [p.name, takePriv(`resolve_${p.name}`)])
    );
    const inputs = fixed.length ? '_inputs' : 'widget';
    const host: DartHost = {
      ...(dispatcher ? { dispatcher } : {}),
      serialize: hasDispatcher,
      ...(featureFormatting ? { transactional: true } : {}),
      prop: (n, self) => {
        const fb = fallbackFields.get(n);
        if (fb) return self ? member(self, fb) : name(fb);
        return member(self ? member(self, inputs) : name(inputs), n);
      },
      repaint: () => {
        const setState: Stmt = {
          kind: 'expr',
          expr: call(name('setState'), [{ kind: 'closure', body: [] }]),
        };
        if (!retiring) return setState;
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
            dispatch: (ret: Type, bodyStmts: Stmt[]) =>
              call(member(name(dispatcher), 'run'), [{ kind: 'closure', body: bodyStmts }], [ret]),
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
      scheduleEffect: (callExpr) => {
        if (!dispatcher) throw new Error('committed effect requires a Flutter action dispatcher');
        return {
          kind: 'expr',
          expr: call(member(name(dispatcher), 'effect'), [
            { kind: 'closure', body: [{ kind: 'expr', expr: callExpr }] },
          ]),
        };
      },
      checkpoint: () => {
        if (!dispatcher) throw new Error('task checkpoint requires a Flutter action dispatcher');
        return {
          kind: 'expr',
          expr: call(member(name(dispatcher), 'checkpoint'), [], [{ name: 'void' }]),
        };
      },
      taskGroup: (fnId) => taskGroups.get(fnId)!,
      extern: (id) => externNames.get(id)!,
      observerBaseline: (watched, value) => {
        const cache = observerCache.get(watched);
        return cache ? { kind: 'expr', expr: bin('=', name(cache), value) } : undefined;
      },
      family: (id) => {
        const { at, root } = familyOf(id);
        return root ? name(at) : member(name(at), 'parts');
      },
      role: (id, role) => {
        const own = familyOf(id);
        return role === undefined ? own.role.member : own.family.roles.get(role)!.member;
      },
      self: partSelf,
      roving: () => name(roving),
      support: useSupport,
      alive: () => name('mounted'),
      signal: (id, value) => {
        const s = body.signals.find((x) => x.id === id)!;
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
      [...topReserved, '_state', ...hostPriv],
      fixed.length
        ? [inputs.slice(1), ...hostPriv.map((memberName) => memberName.slice(1))]
        : hostPriv.map((memberName) => memberName.slice(1)),
      body,
      sharedData
    );
    const { type } = lowered;

    // Widget: inputs and listeners in declaration order.
    const widgetFields = new Set<string>();
    const ctor: Param[] = [{ name: 'key', formal: 'super' }];
    const inits: { field: string; value: Expr }[] = [];
    const fields: Member[] = [];
    for (const p of body.props) {
      checkDartName(p.name, WIDGET_MEMBERS, 'Reserved Widget member.', p.source, [p.id]);
      widgetFields.add(p.name);
      const t = type(p.type);
      const isFallback = p.empty === 'fallback';
      const fieldType: Type = isFallback ? { name: 'Object', nullable: true } : t;
      const listKind = sharedData.listKind(p.type);
      const optional = fieldType.nullable || p.default;
      const param: Param = listKind
        ? { name: p.name, type: fieldType }
        : { name: p.name, formal: 'this' };
      if (isFallback) param.default = name(omittedSentinel);
      else if (p.default) param.default = lowered.literal(p.default);
      if (!optional) param.required = true;
      ctor.push(param);
      if (listKind) {
        const elemType = sharedData.listElementType(p.type);
        if (isFallback) {
          const itemName = p.name === 'item' ? 'el' : 'item';
          const isNumberList = sharedData.data(p.type)?.kind === 'number-list';
          const elemCheck: Type = isNumberList ? { name: 'num' } : elemType;
          const itemsExpr: Expr = isNumberList
            ? call(member(name(p.name), 'map'), [
                {
                  kind: 'closure',
                  params: [{ name: itemName }],
                  body: call(
                    member({ kind: 'as', expr: name(itemName), type: { name: 'num' } }, 'toDouble'),
                    []
                  ),
                },
              ])
            : {
                kind: 'call',
                fn: member(name(p.name), 'cast'),
                types: [elemType],
                args: [],
              };
          inits.push({
            field: p.name,
            value: {
              kind: 'cond',
              test: bin(
                '&&',
                {
                  kind: 'is',
                  expr: name(p.name),
                  type: { name: 'List', args: [{ name: 'Object', nullable: true }] },
                },
                call(member(name(p.name), 'every'), [
                  {
                    kind: 'closure',
                    params: [{ name: itemName }],
                    body: { kind: 'is', expr: name(itemName), type: elemCheck },
                  },
                ])
              ),
              then: {
                kind: 'call',
                fn: member({ kind: 'name', name: 'List', types: [elemType] }, 'unmodifiable'),
                args: [itemsExpr],
              },
              else: name(p.name),
            },
          });
        } else {
          const copy: Expr = {
            kind: 'call',
            fn: member({ kind: 'name', name: 'List', types: [elemType] }, 'unmodifiable'),
            args: [name(p.name)],
          };
          inits.push({
            field: p.name,
            value:
              listKind === 'opt'
                ? {
                    kind: 'cond',
                    test: bin('==', name(p.name), { kind: 'null' }),
                    then: { kind: 'null' },
                    else: copy,
                  }
                : copy,
          });
        }
      }
      fields.push({ kind: 'field', mods: 'final', type: fieldType, name: p.name });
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
    const { controlLabel } = lowered.info;
    if (controlLabel) {
      ctor.push(associationsParam);
      fields.push(associationsField(host.support));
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
    const seen = new Map<string, { source: SourceSpan; bindings: string[] }>();
    const roleMembers = new Set(
      joined.flatMap(({ family, role }) => {
        const spec = family.ir.roles.find(({ name: n }) => family.roles.get(n) === role)!;
        return [
          ...spec.states.map((state) => state.name),
          ...spec.actions.map((action) => action.name),
          ...(spec.focusSelf ? ['focusSelf'] : []),
        ].map(dartMemberName);
      })
    );
    /** A member of the handle, marked when a part interface asks for it. */
    const claim = (exposed: string, fn: string) => {
      const n = dartMemberName(exposed);
      const source = body.behaviors.find((b) => b.binding.id === fn)?.binding.source ?? body.source;
      checkDartName(n, OBJECT_MEMBERS, 'Reserved Object member.', source, [fn]);
      if (seen.has(n)) unsupportedHostName('Flutter', n, source, 'Duplicate Handle member.', [fn]);
      seen.set(n, { source, bindings: [fn] });
      return { name: n, ...(roleMembers.has(n) ? { override: true } : {}) };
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
      const exposed = claim(p.name, p.fn);
      const fn = body.behaviors.find((b) => b.binding.id === p.fn)!;
      handleMembers.push({
        kind: 'method',
        getter: true,
        ret: type(fn.binding.type),
        ...exposed,
        body: [guard, { kind: 'return', value: lowered.value(p.fn, state) }],
      });
    }
    for (const a of lowered.actions) {
      const exposed = claim(a.name, body.actions.find((x) => x.name === a.name)!.fn);
      handleMembers.push({
        kind: 'method',
        ret: a.ret,
        ...exposed,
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
    const capInput = (
      cap: CapabilityUse | undefined,
      inputName: string,
      receiver?: Expr
    ): Expr | undefined => {
      const found = cap?.inputs.find((inp) => inp.name === inputName);
      return found ? lowered.value(found.fn, receiver) : undefined;
    };
    if (focusCommand) {
      const exposed = claim(focusCommand, body.id);
      const disabled = capInput(focusCap, 'disabled', state);
      handleMembers.push({
        kind: 'method',
        ret: { name: 'void' },
        ...exposed,
        namedParams: [
          {
            name: 'preventScroll',
            type: { name: 'bool' },
            default: { kind: 'bool', value: false },
          },
        ],
        body: [
          actionGuard,
          ...(disabled
            ? [{ kind: 'if' as const, cond: disabled, then: [{ kind: 'return' as const }] }]
            : []),
          { kind: 'expr', expr: call(member(member(state, focusNode), 'requestFocus')) },
          ...(syncFocus ? [{ kind: 'expr' as const, expr: call(member(state, syncFocus)) }] : []),
        ],
      });
    }
    checkHiddenTypes(handleMembers, seen);
    const partTypes = joined.map(({ role }): Type => ({ name: role.type }));

    // State: storage, behaviors and the widget tree.
    const render = (node: ViewNode, root = false, styled = false): Expr => {
      if (node.kind === 'text') return call(name(fw('Text')), [lowered.value(node.value)]);
      if (node.kind === 'slot')
        return { kind: 'binary', op: '??', left: member(name('widget'), 'child'), right: SHRINK };
      if (node.kind === 'child') {
        const targetName = bodiesById.get(node.component)?.name ?? node.component;
        return call(name(targetName), [
          named(
            'key',
            call({ kind: 'name', name: fw('ValueKey'), types: [{ name: 'String' }] }, [
              lowered.value(node.key),
            ])
          ),
          ...node.props.map((prop) => named(prop.name, lowered.value(prop.fn))),
        ]);
      }
      const drawing = node.kind === 'svg' ? admitted.drawings.get(node) : undefined;
      if (drawing) {
        const { painter, widget: drawn } = lowerFlutterSvg(
          drawing,
          `_${topNames.take(`${widget}Painter`)}`,
          { fw, support: host.support, value: lowered.value },
          styled
        );
        painters.push(painter);
        return drawn;
      }
      if (node.kind !== 'element')
        throw new Error(`${node.kind} views are not admitted to Flutter`);
      if (node.tag === 'native-control') {
        if (textCap && textCtrl) {
          const disabled = capInput(textCap, 'disabled');
          const readOnly = capInput(textCap, 'readOnly');
          const placeholder = capInput(textCap, 'placeholder');
          const maxLength = capInput(textCap, 'maxLength');
          const args: Arg[] = [
            named('controller', name(textCtrl)),
            named(
              'maxLines',
              textCap.mode === 'multiline' ? { kind: 'null' } : { kind: 'int', value: 1 }
            ),
          ];
          if (disabled) args.push(named('enabled', { kind: 'unary', op: '!', expr: disabled }));
          if (readOnly) args.push(named('readOnly', readOnly));
          if (maxLength) args.push(named('maxLength', call(member(maxLength, 'toInt'))));
          if (placeholder)
            args.push(
              named(
                'decoration',
                call(name(fw('InputDecoration')), [named('hintText', placeholder)])
              )
            );
          return call(name(fw('TextField')), args);
        }
        const imageCap = capOf('image-view');
        if (imageCap) {
          const fit = capInput(imageCap, 'fit');
          const alt = capInput(imageCap, 'alt');
          const decorative = capInput(imageCap, 'decorative');
          const args: Arg[] = [capInput(imageCap, 'src') ?? { kind: 'string', value: '' }];
          if (fit) args.push(named('fit', call(name(host.support('protoBoxFit')), [fit])));
          if (alt)
            args.push(
              named(
                'semanticLabel',
                decorative
                  ? { kind: 'cond', test: decorative, then: { kind: 'null' }, else: alt }
                  : alt
              )
            );
          if (decorative) args.push(named('excludeFromSemantics', decorative));
          return call(member(name(fw('Image')), 'network'), args);
        }
        throw new Error('Flutter native-control has no admitted capability');
      }
      const styleRules = root ? body.capabilities.filter((cap) => cap.kind === 'style-rule') : [];
      const restyled = styled || Boolean(node.style) || styleRules.length > 0;
      const kids = node.children.map((child) => render(child, false, restyled));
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
      if (node.style || styleRules.length) {
        const tokens: Expr = !styleRules.length
          ? lowered.value(node.style!)
          : {
              kind: 'list',
              type: { name: 'String' },
              items: [
                ...(node.style
                  ? [{ kind: 'spread' as const, expr: lowered.value(node.style) }]
                  : []),
                ...styleRules.map(
                  (rule): Expr => ({
                    kind: 'ifItem',
                    cond: capInput(rule, 'when') ?? { kind: 'bool', value: false },
                    item: {
                      kind: 'spread',
                      expr: capInput(rule, 'style') ?? {
                        kind: 'list',
                        const: true,
                        type: { name: 'String' },
                        items: [],
                      },
                    },
                  })
                ),
              ],
            };
        w = {
          kind: 'call',
          fn: name(host.support('TokenStyle')),
          args: [named('tokens', tokens), named('child', w)],
        };
      }
      if (root && controlLabel) {
        const disabled = node.disabled
          ? lowered.value(node.disabled)
          : capInput(capOf('accessible'), 'disabled');
        w = presentControlLabel({
          fact: controlLabel,
          content: w,
          support: host.support,
          framework: fw,
          value: (fn) => lowered.value(fn),
          texts: controlLabel.text.map((text) => lowered.value(text.value)),
          button: node.tag === 'button' || capOf('accessible')?.meta?.role === 'button',
          activate: controlLabel.activate
            ? guardedActivation(
                disabled,
                focusNode
                  ? [
                      { kind: 'expr', expr: call(member(name(focusNode), 'requestFocus')) },
                      ...(syncFocus
                        ? [{ kind: 'expr' as const, expr: call(name(syncFocus)) }]
                        : []),
                    ]
                  : [],
                lowered.entry(controlLabel.activate)
              )
            : undefined,
        });
      }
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
    const pointerFact = (payloadType: ValueType, eventExpr: Expr): Expr =>
      call(name(type(payloadType).name), [
        named(
          'pointerType',
          call(name(host.support('protoPointerType')), [member(eventExpr, 'kind')])
        ),
        named('pointerButtons', {
          kind: 'cond',
          test: bin('==', member(eventExpr, 'buttons'), { kind: 'int', value: 0 }),
          then: { kind: 'string', value: 'none' },
          else: { kind: 'string', value: 'active' },
        }),
      ]);
    const invokeConns = (list: readonly EventConnection[], eventExpr?: Expr): Stmt[] =>
      list.map((conn) => ({
        kind: 'expr',
        expr: call(
          lowered.entry(conn.fn),
          conn.payload && eventExpr ? [pointerFact(conn.payload, eventExpr)] : []
        ),
      }));
    /** A part subscription's action takes the current parts, or nothing. */
    const partsCallback = (fn: string): Expr =>
      body.behaviors.find((behavior) => behavior.binding.id === fn)!.params.length
        ? lowered.entry(fn)
        : { kind: 'closure', params: [{ name: '_' }], body: call(lowered.entry(fn)) };
    // Asking for an entry prints its method, so ask before the methods are listed.
    const partCallbacks = new Map(
      joined.flatMap(({ subscriptions }) =>
        subscriptions.map((sub) => [sub.fn, partsCallback(sub.fn)] as const)
      )
    );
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
    const keyFact = (payloadType: ValueType, event: Expr): Expr => {
      const modifier = (key: string) =>
        member(member(name('HardwareKeyboard'), 'instance'), `is${key}Pressed`);
      return call(name(type(payloadType).name), [
        named('key', call(name(host.support('protoKey')), [event])),
        named('code', call(name(host.support('protoKeyCode')), [event])),
        named('repeat', { kind: 'is', expr: event, type: { name: 'KeyRepeatEvent' } }),
        named('altKey', modifier('Alt')),
        named('ctrlKey', modifier('Control')),
        named('metaKey', modifier('Meta')),
        named('shiftKey', modifier('Shift')),
      ]);
    };
    /** Run one key event's listeners. Every predicate reads the state before the first action. */
    const keyBranches = (list: readonly EventConnection[], event: Expr): Stmt[] =>
      (['key.down', 'key.up'] as const).flatMap((eventName): Stmt[] => {
        const selected = list.filter((conn) => conn.event === eventName);
        if (!selected.length) return [];
        const is = (typeName: string): Expr => ({
          kind: 'is',
          expr: event,
          type: { name: typeName },
        });
        const locals = hostLocals();
        const readsFacts = (fn: string) =>
          body.behaviors.find((behavior) => behavior.binding.id === fn)!.params.length > 0;
        const payload = selected.find(
          ({ fn, response }) => readsFacts(fn) || (response && readsFacts(response.when))
        )?.payload;
        const facts = payload ? locals.take('facts') : '';
        const args = (fn: string) => (readsFacts(fn) ? [name(facts)] : []);
        const tests = selected.flatMap(({ response }) =>
          response ? [{ fn: response.when, local: locals.take('prevented') }] : []
        );
        return [
          {
            kind: 'if',
            cond:
              eventName === 'key.down'
                ? bin('||', is('KeyDownEvent'), is('KeyRepeatEvent'))
                : is('KeyUpEvent'),
            then: [
              ...(payload
                ? [{ kind: 'final' as const, name: facts, init: keyFact(payload, event) }]
                : []),
              ...tests.map(({ fn, local }) => ({
                kind: 'final' as const,
                name: local,
                init: lowered.value(fn, undefined, args(fn)),
              })),
              ...selected.map(({ fn }) => ({
                kind: 'expr' as const,
                expr: call(lowered.entry(fn), args(fn)),
              })),
              ...(tests.length
                ? [
                    {
                      kind: 'return' as const,
                      value: tests
                        .map(({ local }) => name(local))
                        .reduce((left, right) => bin('||', left, right)),
                    },
                  ]
                : []),
            ],
          },
        ];
      });

    // Wrap the root widget with local event connections, view epoch, and Flutter capability bindings.
    let tree = render(body.view, true);
    const root = body.view.kind === 'element' ? body.view : undefined;
    const pressPairs = [
      ['press.commit', 'onTap', false],
      ['press.start', 'onTapDown', true],
      ['press.end', 'onTapUp', true],
      ['press.cancel', 'onTapCancel', false],
    ] as const;
    const pressGroups = pressPairs
      .map(([event, prop, takesArg]) => ({
        event,
        prop,
        takesArg,
        list: localConnections.filter((conn) => conn.event === event),
      }))
      .filter((group) => group.list.length > 0);
    const pressHandler = ({ takesArg, list }: (typeof pressGroups)[number]): Expr =>
      !takesArg && list.length === 1
        ? lowered.entry(list[0]!.fn)
        : {
            kind: 'closure',
            ...(takesArg ? { params: [{ name: '_' }] } : {}),
            body: invokeConns(list),
          };
    if (pressGroups.length) {
      const gestureArgs: Arg[] = [named('behavior', member(name(fw('HitTestBehavior')), 'opaque'))];
      for (const group of pressGroups) {
        const handler = pressHandler(group);
        gestureArgs.push(
          named(
            group.prop,
            group.event === 'press.commit' ? gate(root?.disabled, handler) : handler
          )
        );
      }
      gestureArgs.push(named('child', tree));
      tree = call(name(fw('GestureDetector')), gestureArgs);
      // An activated root or accessible capability already announces itself.
      if (root?.tag === 'button' && !root.activate && !capOf('accessible')) {
        tree = semantics(true, root.disabled, tree);
      }
    }
    const pointerArgs = (pairs: readonly (readonly [event: string, prop: string])[]): Arg[] =>
      pairs.flatMap(([event, prop]) => {
        const list = localConnections.filter((conn) => conn.event === event);
        if (!list.length) return [];
        const hasPayload = list.some((conn) => conn.payload);
        const paramName = hasPayload ? 'e' : '_';
        return [
          named(prop, {
            kind: 'closure',
            params: [{ name: paramName }],
            body: invokeConns(list, hasPayload ? name(paramName) : undefined),
          }),
        ];
      });
    const listenerArgs = pointerArgs([
      ['pointer.down', 'onPointerDown'],
      ['pointer.move', 'onPointerMove'],
      ['pointer.up', 'onPointerUp'],
      ['pointer.cancel', 'onPointerCancel'],
    ]);
    if (listenerArgs.length) {
      tree = call(name(fw('Listener')), [...listenerArgs, named('child', tree)]);
    }
    const mouseArgs = pointerArgs([
      ['pointer.enter', 'onEnter'],
      ['pointer.leave', 'onExit'],
      ['pointer.move', 'onHover'],
    ]);
    if (mouseArgs.length) {
      tree = call(name(fw('MouseRegion')), [...mouseArgs, named('child', tree)]);
    }
    if (hasViewEpoch) {
      tree = call(name(host.support('ProtoViewEpoch')), [
        named('key', name(viewKey)),
        named('onMounted', name(beginView)),
        named('onUnmounted', name(endView)),
        ...(detachInputs ? [named('onDetached', name(detachInputs))] : []),
        named('child', tree),
      ]);
    }
    // The accessible node holds the node of a focus entry, whichever was declared first.
    const wrappers = [...body.capabilities];
    const accessibleAt = wrappers.findIndex((cap) => cap.kind === 'accessible');
    const entryAt = wrappers.findIndex((cap) => cap.kind === 'focusEntry');
    if (accessibleAt >= 0 && entryAt > accessibleAt)
      wrappers.splice(accessibleAt, 0, ...wrappers.splice(entryAt, 1));
    for (const cap of wrappers) {
      switch (cap.kind) {
        case 'scroll':
          tree = call(name(fw('SingleChildScrollView')), [
            named(
              'scrollDirection',
              member(name(fw('Axis')), cap.mode === 'horizontal' ? 'horizontal' : 'vertical')
            ),
            named('child', tree),
          ]);
          break;
        case 'presence':
          if (cap.mode === 'immediate') {
            tree = { kind: 'cond', test: capInput(cap, 'present')!, then: tree, else: SHRINK };
            break;
          }
          tree = call(name(host.support('ProtoPresenceTransition')), [
            named('present', capInput(cap, 'present') ?? { kind: 'bool', value: true }),
            named('milliseconds', capInput(cap, 'duration') ?? { kind: 'double', value: 0 }),
            named('child', tree),
          ]);
          break;
        case 'accessible': {
          const args: Arg[] = [];
          const label = capInput(cap, 'name');
          const toggled = capInput(cap, 'pressed');
          const disabled = capInput(cap, 'disabled');
          const checkedInput = cap.inputs.find((input) => input.name === 'checked');
          const checked = capInput(cap, 'checked');
          const readOnly = capInput(cap, 'readOnly');
          const expanded = capInput(cap, 'expanded');
          const selected = capInput(cap, 'selected');
          const valueText = capInput(cap, 'valueText');
          if (cap.meta?.role === 'button')
            args.push(named('button', { kind: 'bool', value: true }));
          if (cap.meta?.role === 'group')
            args.push(
              named('container', { kind: 'bool', value: true }),
              named('explicitChildNodes', { kind: 'bool', value: true })
            );
          const semanticsRole = { tab: 'tab', tablist: 'tabBar', tabpanel: 'tabPanel' }[
            String(cap.meta?.role)
          ];
          if (semanticsRole) {
            usesSemantics = true;
            args.push(named('role', member(name('SemanticsRole'), semanticsRole)));
          }
          if (cap.meta?.role === 'tablist' || cap.meta?.role === 'tabpanel')
            args.push(named('container', { kind: 'bool', value: true }));
          // A tab bar may only hold tabs, each in a node of its own.
          if (cap.meta?.role === 'tablist')
            args.push(named('explicitChildNodes', { kind: 'bool', value: true }));
          const keyValue = (key: string | { fn: string }): Expr =>
            typeof key === 'string' ? { kind: 'string', value: key } : lowered.value(key.fn);
          // Validation refuses a node that asks for both.
          const hidden = capInput(cap, 'hidden') ?? capInput(cap, 'treeHidden');
          // The id is only worth printing when some part can refer to it.
          const ownPart = cap.meta?.parts?.[0];
          if (ownPart?.role && declarations.registers(ownPart.family, ownPart.role)) {
            const key = keyValue(ownPart.key);
            args.push(
              named(
                'identifier',
                call(member(roleParts(ownPart.family, ownPart.role), 'idOf'), [key])
              )
            );
            const shown = [
              capInput(capOf('presence'), 'present'),
              hidden && ({ kind: 'unary', op: '!', expr: hidden } satisfies Expr),
            ].filter((test) => test !== undefined);
            shownPart = {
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
            controlTargets = {
              kind: 'list',
              items: controls.map(({ target }) =>
                call(member(roleParts(target.family, target.role), 'controlled'), [
                  keyValue(target.key),
                ])
              ),
            };
          }
          if (label) args.push(named('label', label));
          if (toggled) args.push(named('toggled', toggled));
          if (checked && checkedInput) {
            const checkedType = body.behaviors.find((fn) => fn.binding.id === checkedInput.fn)
              ?.binding.type;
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
          if (expanded) args.push(named('expanded', expanded));
          if (selected) args.push(named('selected', selected));
          if (valueText)
            args.push(
              named('value', {
                kind: 'cond',
                test: member(valueText, 'isEmpty'),
                then: { kind: 'null' },
                else: valueText,
              })
            );
          if (disabled) args.push(named('enabled', { kind: 'unary', op: '!', expr: disabled }));
          if (cap.callback)
            args.push(named('onTap', { kind: 'arrow', value: call(lowered.entry(cap.callback)) }));
          if (args.length || !hidden)
            tree = call(name(fw('Semantics')), [...args, named('child', tree)]);
          if (hidden)
            tree = call(name(fw('ExcludeSemantics')), [
              named('excluding', hidden),
              named('child', tree),
            ]);
          break;
        }
        case 'focusRoving':
          tree = call(name(host.support('ProtoFocus')), [
            named('focusNode', name(roving)),
            named('includeSemantics', { kind: 'bool', value: false }),
            named('child', tree),
          ]);
          break;
        case 'focusEntry': {
          // Without a fallback the region itself is never a stop.
          if (cap.policies?.fallback === 'none') break;
          const disabled = capInput(cap, 'disabled');
          tree = call(name(host.support('ProtoFocus')), [
            ...(disabled
              ? [named('canRequestFocus', { kind: 'unary', op: '!', expr: disabled })]
              : []),
            ...(entryNode ? [named('focusNode', name(entryNode))] : []),
            named('child', tree),
          ]);
          break;
        }
        case 'focusScope':
          tree = call(name(fw('FocusScope')), [named('child', tree)]);
          break;
        case 'boundary': {
          const outside = capInput(cap, 'closeOnOutsidePress');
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
          tree = call(name(fw('TapRegion')), [
            named(
              'onTapOutside',
              outside
                ? { kind: 'cond', test: outside, then: invoke, else: { kind: 'null' } }
                : invoke
            ),
            named('child', tree),
          ]);
          break;
        }
      }
    }
    if (body.view.kind === 'svg' && admitted.drawings.get(body.view)!.hidden && capOf('accessible'))
      tree = call(name(fw('ExcludeSemantics')), [named('child', tree)]);
    const hasLocalKeys = keyDown.length > 0 || keyUp.length > 0;
    if (focusCap || hasLocalKeys) {
      const focusDisabled = capInput(focusCap, 'disabled');
      const args: Arg[] = [];
      if (focusDisabled)
        args.push(named('canRequestFocus', { kind: 'unary', op: '!', expr: focusDisabled }));
      if (focusNode) args.push(named('focusNode', name(focusNode)));
      if (hasLocalKeys) {
        args.push(
          named('onKeyEvent', {
            kind: 'closure',
            params: [{ name: '_' }, { name: 'e' }],
            body: [
              ...keyBranches([...keyDown, ...keyUp], name('e')),
              { kind: 'return', value: member(name(fw('KeyEventResult')), 'ignored') },
            ],
          })
        );
      }
      args.push(named('child', tree));
      // A node that computes its stop must not be read by the widget that builds it.
      const computed = capInput(focusCap, 'selected') ?? capInput(focusCap, 'active');
      tree = call(name(hasLocalKeys || computed ? host.support('ProtoFocus') : fw('Focus')), args);
      // A focused surface takes the keys the app maps to activation, as Flutter's buttons do.
      const press = pressGroups.find((group) => group.event === 'press.commit');
      if (focusCap && (press || root?.activate))
        tree = call(name(host.support('ProtoPress')), [
          named(
            'onPress',
            gate(root?.disabled, press ? pressHandler(press) : lowered.entry(root!.activate!))
          ),
          named('child', tree),
        ]);
    }
    // Focus, press and label of a tab belong to the one node its tab bar holds.
    if (capOf('accessible')?.meta?.role === 'tab')
      tree = call(name(fw('MergeSemantics')), [named('child', tree)]);
    const buildTree: Expr = overlayCtrl
      ? call(name(fw('OverlayPortal')), [
          named('controller', name(overlayCtrl)),
          named('overlayChildBuilder', { kind: 'closure', params: [{ name: '_' }], body: tree }),
          named('child', SHRINK),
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
      return { key: contextKey(prov.key), snap, value };
    });
    let providedTree = buildTree;
    for (const { at, root } of joined)
      if (root)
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
        {
          kind: 'expr',
          expr: call(member(name(fw('FlutterError')), 'reportError'), [name(errorName)]),
        },
      ],
    });
    const nativeInitStmts: Stmt[] = [];
    const nativeUpdateStmts: Stmt[] = [];
    if (overlayCtrl) {
      const syncOverlay = (): Stmt => ({
        kind: 'expr',
        expr: call(name(host.support('syncOverlayPortal')), [
          name('this'),
          name(overlayCtrl),
          capInput(overlayCap, 'open') ?? { kind: 'bool', value: false },
        ]),
      });
      nativeInitStmts.push(syncOverlay());
      nativeUpdateStmts.push(syncOverlay());
    }
    if (textCtrl && textCap) {
      const valInput = textCap.inputs.find((inp) => inp.name === 'value');
      const val = valInput ? lowered.value(valInput.fn) : undefined;
      const defVal = capInput(textCap, 'defaultValue');
      const initialText: Expr =
        val && defVal ? bin('??', val, defVal) : (val ?? defVal ?? { kind: 'string', value: '' });
      nativeInitStmts.push({
        kind: 'expr',
        expr: bin(
          '=',
          name(textCtrl),
          call(name(fw('TextEditingController')), [named('text', initialText)])
        ),
      });
      if (valInput) {
        const valBehavior = body.behaviors.find((behavior) => behavior.binding.id === valInput.fn);
        const valNullable = valBehavior ? type(valBehavior.binding.type).nullable : true;
        const nextText = hostLocals().take('nextText');
        nativeUpdateStmts.push(
          { kind: 'final', name: nextText, init: lowered.value(valInput.fn) },
          {
            kind: 'if',
            cond: valNullable
              ? bin(
                  '&&',
                  bin('!=', name(nextText), { kind: 'null' }),
                  bin('!=', member(name(textCtrl), 'text'), name(nextText))
                )
              : bin('!=', member(name(textCtrl), 'text'), name(nextText)),
            then: [
              {
                kind: 'expr',
                expr: bin('=', member(name(textCtrl), 'text'), name(nextText)),
              },
            ],
          }
        );
      }
    }
    if (syncFocus) {
      nativeInitStmts.push(
        {
          kind: 'expr',
          expr: call(member(member(name(fw('FocusManager')), 'instance'), 'addListener'), [
            name(syncFocus),
          ]),
        },
        {
          kind: 'expr',
          expr: call(
            member(member(name(fw('FocusManager')), 'instance'), 'addHighlightModeListener'),
            [name(highlightChanged)]
          ),
        }
      );
    }

    const depStmts: Stmt[] = [];
    if (globalPointer) {
      depStmts.push({
        kind: 'expr',
        expr: bin(
          '=',
          name(globalViewId),
          member(call(member(name(fw('View')), 'of'), [name('context')]), 'viewId')
        ),
      });
    }
    if (prefPublish) {
      depStmts.push({
        kind: 'expr',
        expr: call(
          lowered.entry(prefPublish.fn),
          prefPublish.keys.map((key) =>
            call(name(host.support('protoPreference')), [
              name('context'),
              { kind: 'string', value: key },
            ])
          )
        ),
      });
    }
    const afterFrame = (then: Stmt[]): Stmt => {
      const body: Stmt[] = [{ kind: 'if', cond: name('mounted'), then }];
      // A part shares the queue that runs before the checks on its family.
      return {
        kind: 'expr',
        expr: joined.length
          ? call(name(host.support('protoAfterFrame')), [{ kind: 'closure', body }])
          : call(member(member(name(fw('WidgetsBinding')), 'instance'), 'addPostFrameCallback'), [
              { kind: 'closure', params: [{ name: '_' }], body },
            ]),
      };
    };
    if (observeInputs) depStmts.push({ kind: 'expr', expr: call(name(observeInputs)) });
    if (hasCreated)
      depStmts.push({
        kind: 'if',
        cond: { kind: 'unary', op: '!', expr: name(createdFlag) },
        then: [
          { kind: 'expr', expr: bin('=', name(createdFlag), { kind: 'bool', value: true }) },
          afterFrame(
            body.created.map((fnId) => ({ kind: 'expr', expr: lowered.actionCall(fnId) }))
          ),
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
    updateStmts.push(...nativeUpdateStmts);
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
              {
                kind: 'if',
                cond: { kind: 'unary', op: '!', expr: name(viewMounted) },
                then: [{ kind: 'return' }],
              },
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
                [
                  ...(detachInputs
                    ? [{ kind: 'expr' as const, expr: call(name(detachInputs)) }]
                    : []),
                  ...viewTasks.map((task) => ({
                    kind: 'expr' as const,
                    expr: call(member(name(taskGroups.get(task.fn)!), 'endView')),
                  })),
                  ...(body.unmounted ?? []).map((fnId) => ({
                    kind: 'expr' as const,
                    expr:
                      dispatcher && info.partActions.size
                        ? call(member(name(dispatcher), 'inPlace'), [
                            { kind: 'arrow', value: lowered.actionCall(fnId) },
                          ])
                        : lowered.actionCall(fnId),
                  })),
                ],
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
    const globalRoutes = (op: 'add' | 'remove'): Stmt[] => [
      ...(globalPointer
        ? [
            {
              kind: 'expr' as const,
              expr: call(
                member(
                  member(member(name('GestureBinding'), 'instance'), 'pointerRouter'),
                  `${op}GlobalRoute`
                ),
                [name(globalPointer)]
              ),
            },
          ]
        : []),
      ...(globalKey
        ? [
            {
              kind: 'expr' as const,
              expr: call(member(name(host.support('ProtoKeys')), op), [name(globalKey)]),
            },
          ]
        : []),
    ];
    const globalInputMethods: Member[] = globalAttached
      ? (() => {
          const eventParam = 'event';
          const branches: Stmt[] = [];
          const eventTests: readonly (readonly [string, Expr])[] = [
            [
              'pointer.down',
              { kind: 'is', expr: name(eventParam), type: { name: 'PointerDownEvent' } },
            ],
            [
              'pointer.move',
              bin(
                '||',
                { kind: 'is', expr: name(eventParam), type: { name: 'PointerMoveEvent' } },
                { kind: 'is', expr: name(eventParam), type: { name: 'PointerHoverEvent' } }
              ),
            ],
            [
              'pointer.up',
              { kind: 'is', expr: name(eventParam), type: { name: 'PointerUpEvent' } },
            ],
            [
              'pointer.cancel',
              { kind: 'is', expr: name(eventParam), type: { name: 'PointerCancelEvent' } },
            ],
          ];
          for (const [eventName, cond] of eventTests) {
            const selected = pointerGlobals.filter((conn) => conn.event === eventName);
            if (!selected.length) continue;
            branches.push({
              kind: 'if',
              cond,
              then: invokeConns(selected, name(eventParam)),
            });
          }
          const guardParts: Expr[] = [
            { kind: 'unary', op: '!', expr: name('mounted') },
            ...(retiring ? [name(retiring)] : []),
            { kind: 'unary', op: '!', expr: name(globalAttached) },
          ];
          const guardCond = guardParts
            .slice(1)
            .reduce((acc, part) => bin('||', acc, part), guardParts[0]!);
          return [
            {
              kind: 'method',
              ret: { name: 'void' },
              name: detachInputs,
              body: [
                {
                  kind: 'if',
                  cond: { kind: 'unary', op: '!', expr: name(globalAttached) },
                  then: [{ kind: 'return' }],
                },
                {
                  kind: 'expr',
                  expr: bin('=', name(globalAttached), { kind: 'bool', value: false }),
                },
                ...globalRoutes('remove'),
              ],
            },
            ...(globalPointer
              ? [
                  {
                    kind: 'method' as const,
                    ret: { name: 'void' },
                    name: globalPointer,
                    params: [{ name: eventParam, type: { name: 'PointerEvent' } }],
                    body: [
                      {
                        kind: 'if' as const,
                        cond: bin(
                          '||',
                          guardCond,
                          bin('!=', member(name(eventParam), 'viewId'), name(globalViewId))
                        ),
                        then: [{ kind: 'return' as const }],
                      },
                      ...branches,
                    ],
                  },
                ]
              : []),
            ...(globalKey
              ? [
                  {
                    kind: 'method' as const,
                    ret: { name: 'bool' },
                    name: globalKey,
                    params: [{ name: eventParam, type: { name: 'KeyEvent' } }],
                    body: [
                      {
                        kind: 'if' as const,
                        cond: guardCond,
                        then: [{ kind: 'return' as const, value: { kind: 'bool', value: false } }],
                      },
                      ...keyBranches(keyGlobals, name(eventParam)),
                      { kind: 'return' as const, value: { kind: 'bool', value: false } },
                    ] as Stmt[],
                  },
                ]
              : []),
          ];
        })()
      : [];
    const focusSyncMethods: Member[] =
      syncFocus && focusPublish
        ? (() => {
            const focused = hostLocals().take('focused');
            return [
              {
                kind: 'method',
                ret: { name: 'void' },
                name: syncFocus,
                body: [
                  {
                    kind: 'if',
                    cond: { kind: 'unary', op: '!', expr: name('mounted') },
                    then: [{ kind: 'return' }],
                  },
                  {
                    kind: 'final',
                    name: focused,
                    init: member(name(focusNode), 'hasPrimaryFocus'),
                  },
                  {
                    kind: 'expr',
                    expr: call(lowered.entry(focusPublish), [
                      name(focused),
                      bin(
                        '&&',
                        name(focused),
                        bin(
                          '==',
                          member(member(name(fw('FocusManager')), 'instance'), 'highlightMode'),
                          member(name(fw('FocusHighlightMode')), 'traditional')
                        )
                      ),
                    ]),
                  },
                ],
              },
              {
                kind: 'method',
                ret: { name: 'void' },
                name: highlightChanged,
                params: [{ name: '_', type: { name: fw('FocusHighlightMode') } }],
                body: call(name(syncFocus)),
              },
            ];
          })()
        : [];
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
              const watchedType = body.behaviors.find((behavior) => behavior.binding.id === id)!
                .binding.type;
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
              init: expressions
                .slice(1)
                .reduce((acc, expression) => bin('||', acc, expression), expressions[0]!),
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
                  {
                    kind: 'expr',
                    expr: bin('=', name(observersReady), { kind: 'bool', value: true }),
                  },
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
      const keyConst = contextKey(c.key);
      if (c.optional) {
        const readOnce = call(member(name(keyConst), 'tryReadOnce'), [name('context')]);
        const depend = call(member(name(keyConst), 'tryDepend'), [name('context')]);
        if (c.read) {
          contextFields.push({
            kind: 'field',
            mods: '',
            type: { name: host.support('ProtoContextSource'), args: [c.type], nullable: true },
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
          contextDeps.push({ kind: 'expr', expr: depend });
        }
        continue;
      }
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
    const partKey = (id: string) =>
      shownPart?.family === id
        ? [named('key', { kind: 'arrow', value: shownPart.key } satisfies Expr)]
        : [];
    const partInits = joined.flatMap(({ id, at, root, role, subscriptions }): Stmt[] => [
      ...(root
        ? [
            {
              kind: 'expr' as const,
              expr: call(member(member(name(at), role.member), 'join'), [
                name('context'),
                partSelf(),
                ...partKey(id),
              ]),
            },
          ]
        : []),
      ...subscriptions.map(
        (sub): Stmt => ({
          kind: 'expr',
          expr: call(name(host.support('protoWatchParts')), [
            name('this'),
            {
              kind: 'arrow',
              value: roleParts(id, sub.role),
            },
            partCallbacks.get(sub.fn)!,
          ]),
        })
      ),
    ]);
    if (controlTargets)
      partInits.push({
        kind: 'expr',
        expr: call(name(host.support('protoWatchControls')), [
          name('this'),
          { kind: 'arrow', value: controlTargets },
          {
            kind: 'closure',
            params: [{ name: 'ids' }],
            body: call(name('setState'), [
              { kind: 'arrow', value: bin('=', name(controlsField), name('ids')) },
            ]),
          },
        ]),
      });
    const initState = [...contextInits, ...fieldInits, ...nativeInitStmts, ...partInits];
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
    if (globalPointer)
      stateMembers.push({ kind: 'field', mods: 'late', type: { name: 'int' }, name: globalViewId });
    if (globalAttached)
      stateMembers.push({
        kind: 'field',
        mods: '',
        type: { name: 'bool' },
        name: globalAttached,
        init: { kind: 'bool', value: false },
      });
    for (const task of reachedTasks) {
      const resultType = type(body.behaviors.find((b) => b.binding.id === task.fn)!.binding.type);
      stateMembers.push({
        kind: 'field',
        mods: 'late final',
        type: { name: host.support('OwnedTaskGroup'), args: [resultType] },
        name: taskGroups.get(task.fn)!,
        init: call(name(host.support('OwnedTaskGroup')), [
          name(dispatcher),
          member(name(host.support('TaskPolicy')), task.policy),
          ...(task.lifetime === 'view'
            ? [named('ownerActive', { kind: 'bool', value: false })]
            : []),
        ]),
      });
    }
    if (observersReady) {
      stateMembers.push({
        kind: 'field',
        mods: '',
        type: { name: 'bool' },
        name: observersReady,
        init: { kind: 'bool', value: false },
      });
      for (const [id, cache] of observerCache) {
        const watchedType = body.behaviors.find((behavior) => behavior.binding.id === id)!.binding
          .type;
        stateMembers.push({ kind: 'field', mods: 'late', type: type(watchedType), name: cache });
      }
    }
    if (fixed.length)
      stateMembers.push({ kind: 'field', mods: 'late', type: { name: widget }, name: inputs });
    for (const p of fallbackProps) {
      stateMembers.push({
        kind: 'field',
        mods: 'late',
        type: type(p.type),
        name: fallbackFields.get(p.name)!,
      });
    }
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
    if (overlayCtrl)
      stateMembers.push({
        kind: 'field',
        mods: 'final',
        type: { name: fw('OverlayPortalController') },
        name: overlayCtrl,
        init: call(name(fw('OverlayPortalController'))),
      });
    if (textCtrl)
      stateMembers.push({
        kind: 'field',
        mods: 'late final',
        type: { name: fw('TextEditingController') },
        name: textCtrl,
      });
    const liveInputs = (cap: Parameters<typeof capInput>[0], keys: string[]): Arg[] =>
      keys.flatMap((key) => {
        const value = capInput(cap, key);
        return value ? [named(key, { kind: 'arrow', value })] : [];
      });
    const statusArgs = liveInputs(focusCap, ['selected', 'active']);
    if (focusNode)
      stateMembers.push({
        kind: 'field',
        mods: statusArgs.length ? 'late final' : 'final',
        ...(statusArgs.length ? {} : { type: { name: fw('FocusNode') } }),
        name: focusNode,
        init: statusArgs.length
          ? call(name(host.support('ProtoRovingNode')), statusArgs)
          : call(name(fw('FocusNode'))),
      });
    if (roving) {
      const cap = capOf('focusRoving')!;
      stateMembers.push({
        kind: 'field',
        mods: 'late final',
        name: roving,
        init: call(name(host.support('ProtoRovingGroup')), [
          ...Object.entries(cap.policies ?? {}).map(([key, value]) =>
            named(
              key,
              key === 'orientation'
                ? { kind: 'arrow', value: { kind: 'string', value: String(value) } }
                : { kind: 'string', value: String(value) }
            )
          ),
          ...liveInputs(cap, ['orientation', 'loop']),
        ]),
      });
    }
    if (entryNode)
      stateMembers.push({
        kind: 'field',
        mods: 'final',
        name: entryNode,
        init: call(name(host.support('ProtoEntryNode'))),
      });
    if (controlsField)
      stateMembers.push({
        kind: 'field',
        mods: '',
        type: { name: 'Set', args: [{ name: 'String' }], nullable: true },
        name: controlsField,
      });
    for (const { id, at, root, family, role } of joined)
      stateMembers.push({
        kind: 'field',
        mods: root ? 'final' : 'late final',
        name: at,
        init: root
          ? call(name(family.type))
          : call(
              {
                kind: 'name',
                name: host.support('ProtoPart'),
                types: [{ name: family.type }, { name: role.type }],
              },
              [
                partSelf(),
                {
                  kind: 'closure',
                  params: [{ name: 'parts' }],
                  body: member(name('parts'), role.member),
                },
                ...partKey(id),
              ]
            ),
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
    const fallbackInitStmts: Stmt[] = fallbackProps.map((p) => ({
      kind: 'expr',
      expr: bin(
        '=',
        name(fallbackFields.get(p.name)!),
        call(name(fallbackResolvers.get(p.name)!), [
          member(name('widget'), p.name),
          lowered.literal(p.default!),
        ])
      ),
    }));
    const fallbackUpdateStmts: Stmt[] = fallbackProps.map((p) => ({
      kind: 'expr',
      expr: bin('=', name(fallbackFields.get(p.name)!), {
        kind: 'cond',
        test: call(name('identical'), [member(name('widget'), p.name), name(omittedSentinel)]),
        then: lowered.literal(p.default!),
        else: call(name(fallbackResolvers.get(p.name)!), [
          member(name('widget'), p.name),
          name(fallbackFields.get(p.name)!),
        ]),
      }),
    }));
    if (fallbackInitStmts.length) initState.unshift(...fallbackInitStmts);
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
    const members = joined.filter(({ root }) => !root);
    if (contextDeps.length || depStmts.length || members.length) {
      if (stateMembers.length) stateMembers.push(undefined);
      stateMembers.push({
        kind: 'method',
        override: true,
        ret: { name: 'void' },
        name: 'didChangeDependencies',
        body: [
          { kind: 'expr', expr: call(member(name('super'), 'didChangeDependencies')) },
          ...members.map(
            ({ at }): Stmt => ({
              kind: 'expr',
              expr: call(member(name(at), 'attach'), [name('context')]),
            })
          ),
          ...contextDeps,
          ...depStmts,
        ],
      });
    }
    if (members.length)
      stateMembers.push(
        undefined,
        lifecycle(
          'deactivate',
          members.map(({ at }) => ({ kind: 'expr', expr: call(member(name(at), 'detach')) })),
          [],
          false
        )
      );
    // A fixed input keeps the presence it was constructed with; a rejected update keeps the
    // inputs the State last accepted.
    if (fixed.length || fallbackUpdateStmts.length || updateStmts.length) {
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
      lifecycleBody.push(...fallbackUpdateStmts, ...updateStmts);
      stateMembers.push(
        undefined,
        lifecycle('didUpdateWidget', lifecycleBody, [
          { name: oldWidgetName, type: { name: widget }, covariant: true },
        ])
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
          ...(globalAttached
            ? [
                {
                  kind: 'if' as const,
                  cond: { kind: 'unary' as const, op: '!' as const, expr: name(globalAttached) },
                  then: [
                    {
                      kind: 'expr' as const,
                      expr: bin('=', name(globalAttached), { kind: 'bool', value: true }),
                    },
                    ...globalRoutes('add'),
                  ],
                },
              ]
            : []),
          { kind: 'if', cond: name(viewMounted), then: [{ kind: 'return' }] },
          { kind: 'expr', expr: bin('=', name(viewMounted), { kind: 'bool', value: true }) },
          ...viewTasks.map((task) => ({
            kind: 'expr' as const,
            expr: call(member(name(taskGroups.get(task.fn)!), 'beginView')),
          })),
        ],
      });
      hostMethods.push(endViewMethod!);
    }
    const fallbackMethods: Member[] = fallbackProps.map((p) => {
      const t = type(p.type);
      const v = name('v');
      const params: Param[] = [
        { name: 'v', type: { name: 'Object', nullable: true } },
        { name: 'fallback', type: t },
      ];
      if (p.type === 'number') {
        const n = name('n');
        const validCond: Expr = p.constraints
          ? { kind: 'unary', op: '!', expr: lowered.numberInvalid(n, p.constraints) }
          : member(n, 'isFinite');
        return {
          kind: 'method',
          ret: t,
          name: fallbackResolvers.get(p.name)!,
          params,
          body: [
            {
              kind: 'if',
              cond: { kind: 'is', expr: v, type: { name: 'num' } },
              then: [
                {
                  kind: 'final',
                  name: 'n',
                  type: { name: 'double' },
                  init: call(member(v, 'toDouble'), []),
                },
                { kind: 'if', cond: validCond, then: [{ kind: 'return', value: n }] },
              ],
            },
            { kind: 'return', value: name('fallback') },
          ],
        };
      }
      if (sharedData.data(p.type)?.kind === 'number-list') {
        const list = name('list');
        const validCond: Expr = p.constraints
          ? { kind: 'unary', op: '!', expr: lowered.numberListInvalid(list, p.constraints) }
          : {
              kind: 'unary',
              op: '!',
              expr: call(member(list, 'any'), [
                {
                  kind: 'closure',
                  params: [{ name: 'item' }],
                  body: [
                    {
                      kind: 'return',
                      value: { kind: 'unary', op: '!', expr: member(name('item'), 'isFinite') },
                    },
                  ],
                },
              ]),
            };
        return {
          kind: 'method',
          ret: t,
          name: fallbackResolvers.get(p.name)!,
          params,
          body: [
            {
              kind: 'if',
              cond: bin(
                '&&',
                {
                  kind: 'is',
                  expr: v,
                  type: { name: 'List', args: [{ name: 'Object', nullable: true }] },
                },
                call(member(v, 'every'), [
                  {
                    kind: 'closure',
                    params: [{ name: 'item' }],
                    body: { kind: 'is', expr: name('item'), type: { name: 'num' } },
                  },
                ])
              ),
              then: [
                {
                  kind: 'final',
                  name: 'list',
                  type: t,
                  init: {
                    kind: 'call',
                    fn: member(
                      { kind: 'name', name: 'List', types: [{ name: 'double' }] },
                      'unmodifiable'
                    ),
                    args: [
                      call(member(v, 'map'), [
                        {
                          kind: 'closure',
                          params: [{ name: 'item' }],
                          body: call(
                            member(
                              { kind: 'as', expr: name('item'), type: { name: 'num' } },
                              'toDouble'
                            ),
                            []
                          ),
                        },
                      ]),
                    ],
                  },
                },
                { kind: 'if', cond: validCond, then: [{ kind: 'return', value: list }] },
              ],
            },
            { kind: 'return', value: name('fallback') },
          ],
        };
      }
      if (sharedData.listKind(p.type)) {
        const elemType = sharedData.listElementType(p.type);
        return {
          kind: 'method',
          ret: t,
          name: fallbackResolvers.get(p.name)!,
          params,
          body: [
            {
              kind: 'if',
              cond: bin(
                '&&',
                {
                  kind: 'is',
                  expr: v,
                  type: { name: 'List', args: [{ name: 'Object', nullable: true }] },
                },
                call(member(v, 'every'), [
                  {
                    kind: 'closure',
                    params: [{ name: 'item' }],
                    body: { kind: 'is', expr: name('item'), type: elemType },
                  },
                ])
              ),
              then: [
                {
                  kind: 'return',
                  value: {
                    kind: 'call',
                    fn: member({ kind: 'name', name: 'List', types: [elemType] }, 'unmodifiable'),
                    args: [
                      {
                        kind: 'call',
                        fn: member(v, 'cast'),
                        types: [elemType],
                        args: [],
                      },
                    ],
                  },
                },
              ],
            },
            { kind: 'return', value: name('fallback') },
          ],
        };
      }
      let validCond: Expr = { kind: 'is', expr: v, type: t };
      if (p.options) {
        validCond = bin(
          '&&',
          validCond,
          call(
            member(
              {
                kind: 'list',
                const: true,
                type: { name: 'String' },
                items: p.options.map((opt) => ({ kind: 'string', value: opt })),
              },
              'contains'
            ),
            [v]
          )
        );
      }
      return {
        kind: 'method',
        ret: t,
        name: fallbackResolvers.get(p.name)!,
        params,
        body: [
          { kind: 'if', cond: validCond, then: [{ kind: 'return', value: v }] },
          { kind: 'return', value: name('fallback') },
        ],
      };
    });
    hostMethods.push(...fallbackMethods, ...globalInputMethods, ...focusSyncMethods);
    if (observerMethod) hostMethods.push(observerMethod);
    const disposeNames = hostLocals();
    const disposeErrors = disposeNames.take('errors');
    const disposeError = disposeNames.take('error');
    const disposeStack = disposeNames.take('stack');
    if (
      retiring ||
      hasViewEpoch ||
      detachInputs ||
      textCtrl ||
      focusNode ||
      roving ||
      entryNode ||
      reachedTasks.length
    ) {
      const disposeOps: Stmt[] = [
        ...(retiring
          ? [
              {
                kind: 'expr' as const,
                expr: bin('=', name(retiring), { kind: 'bool', value: true }),
              },
            ]
          : []),
        ...(detachInputs ? [{ kind: 'expr' as const, expr: call(name(detachInputs)) }] : []),
        ...reachedTasks.map((task) => ({
          kind: 'expr' as const,
          expr: call(member(name(taskGroups.get(task.fn)!), 'dispose')),
        })),
        ...(textCtrl
          ? [{ kind: 'expr' as const, expr: call(member(name(textCtrl), 'dispose')) }]
          : []),
        ...(syncFocus
          ? [
              {
                kind: 'expr' as const,
                expr: call(member(member(name(fw('FocusManager')), 'instance'), 'removeListener'), [
                  name(syncFocus),
                ]),
              },
              {
                kind: 'expr' as const,
                expr: call(
                  member(
                    member(name(fw('FocusManager')), 'instance'),
                    'removeHighlightModeListener'
                  ),
                  [name(highlightChanged)]
                ),
              },
            ]
          : []),
        ...[focusNode, roving, entryNode]
          .filter(Boolean)
          .map((node) => ({ kind: 'expr' as const, expr: call(member(name(node), 'dispose')) })),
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
    const bodyDecls: Decl[] = [
      widgetClass,
      {
        kind: 'class',
        name: stateCls,
        extends: { name: fw('State'), args: [{ name: widget }] },
        ...(!hasHandle && partTypes.length ? { implements: partTypes } : {}),
        members: stateMembers,
      },
      ...painters,
    ];
    if (hasHandle)
      bodyDecls.push({
        kind: 'class',
        name: handleCls,
        ...(partTypes.length ? { implements: partTypes } : {}),
        members: [
          { kind: 'ctor', name: `${handleCls}._`, params: [{ name: '_state', formal: 'this' }] },
          undefined,
          { kind: 'field', mods: 'final', type: { name: stateCls }, name: '_state' },
          ...handleMembers.flatMap((m) => [undefined, m]),
        ],
      });
    if (lowered.casts) emitsCasts = true;
    return bodyDecls;
  };

  const bodyDecls = allBodies.flatMap(lowerBody);

  // Nominal Context keys: marker classes and top-level ProtoContextKey constants.
  const contextDecls: Decl[] = [];
  for (const key of contextKeys)
    contextDecls.push(...contextKeyDecls({ ...key, name: key.constName }, sharedData, useSupport));
  const partDecls = declarations.decls((t) => sharedData.type(t));

  return {
    ...(emitsCasts
      ? {
          header: [
            'Preserve explicit union casts; Dart can narrow some branches more than the IR.',
            'ignore_for_file: unnecessary_cast',
          ],
        }
      : {}),
    imports: [
      ...(usesGestures ? [{ uri: 'package:flutter/gestures.dart' }] : []),
      ...(usesMaterial
        ? [{ uri: 'package:flutter/material.dart', ...(prefix ? { as: prefix } : {}) }]
        : []),
      ...(usesSemantics ? [{ uri: 'package:flutter/semantics.dart' }] : []),
      ...(usesServices ? [{ uri: 'package:flutter/services.dart' }] : []),
      ...(!usesMaterial
        ? [{ uri: 'package:flutter/widgets.dart', ...(prefix ? { as: prefix } : {}) }]
        : []),
      ...(usesSupport ? [{ uri: support }] : []),
      ...declarations.imports(),
      ...[...externImports].map(([uri, as]) => ({ uri, as })),
    ],
    decls: [
      ...(omittedSentinel
        ? [
            {
              kind: 'class' as const,
              mods: 'final',
              name: omittedSentinelType,
              members: [
                {
                  kind: 'ctor' as const,
                  const: true,
                  name: `${omittedSentinelType}._`,
                  params: [],
                },
              ],
            },
            {
              kind: 'const' as const,
              name: omittedSentinel,
              type: { name: omittedSentinelType },
              init: call(name(`${omittedSentinelType}._`), []),
            },
          ]
        : []),
      ...sharedData.decls(),
      ...contextDecls,
      ...partDecls,
      ...bodyDecls,
    ],
  };
}
