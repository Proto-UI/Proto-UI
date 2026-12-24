/**
 * Flutter host for the native Dart lowering: a StatefulWidget whose constructor carries the
 * inputs and listeners, a State that owns the fields and behaviors, and a Handle exposing
 * projections and actions while the State is mounted. A body with fixed-instance inputs reads
 * every input from the last widget whose update it accepted.
 */
import {
  componentBodies,
  type CapabilityKind,
  type ComponentBody,
  type SourceSpan,
  type ValueType,
} from '../ir.ts';
import { affectedObservers, type LoweredUnit } from '../middle.ts';
import { NameAllocator } from '../emit/names.ts';
import type { Decl, Expr, Library, Stmt, Type } from '../emit/dart-ast.ts';
import { createDartData, lowerDartBody, type DartHost } from '../emit/dart-local.ts';
import { checkDartName, CLASS_RESERVED } from '../emit/dart-names.ts';
import { eventPropName } from '../targets/host-props.ts';
import { checkFlutterTopology, type FlutterAdmission } from '../targets/flutter-admission.ts';
import { unsupportedHostName } from '../targets/validate.ts';
import type { SharedModules } from '../shared-declarations.ts';
import { camelCase, contextKeyDecls, flutterDeclarations } from './flutter-parts.ts';
import { FLUTTER_SVG_NAMES } from './flutter-svg.ts';
import {
  bin,
  call,
  findCapOf,
  member,
  name,
  UNRESERVED,
  type FlutterBodyContext,
  type FlutterImportFlags,
  type FlutterLibraryContext,
  type JoinedFamily,
} from './flutter/ast.ts';
import { buildStateClass } from './flutter/state-class.ts';
import { buildViewAndMethod } from './flutter/view-and-capabilities.ts';
import { buildHandleDecls, buildWidgetClass } from './flutter/widget-and-handle.ts';

const EMPTY_ADMISSION: FlutterAdmission = {
  claimed: new Set(),
  externBindings: new Map(),
  drawings: new Map(),
};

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
  const shrink: Expr = {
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
  const flags: FlutterImportFlags = {
    usesSupport: false,
    usesMaterial: false,
    usesServices: false,
    usesGestures: false,
    usesSemantics: false,
    emitsCasts: false,
  };
  const useSupport = (n: string) => ((flags.usesSupport = true), n);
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
  const lib: FlutterLibraryContext = {
    unit,
    admitted,
    bodiesById,
    topNames,
    prefix,
    fw,
    shrink,
    omittedSentinel,
    flags,
    declarations,
    contextKey,
    topReserved,
    sharedData,
  };

  const lowerBody = (body: ComponentBody): Decl[] => {
    const info = unit.bodies.get(body.id)!;
    const widget = body.name,
      stateCls = `${widget}State`,
      handleCls = `${widget}Handle`;
    const capOf = <K extends CapabilityKind>(kind: K) => findCapOf(body, kind);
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
    if (textCap) flags.usesMaterial = true;
    if (keyDown.length || keyUp.length || keyGlobals.length) flags.usesServices = true;
    if (pointerGlobals.length) flags.usesGestures = true;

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
    const joined: JoinedFamily[] = body.capabilities.flatMap((cap) => {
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

    const ctx: FlutterBodyContext = {
      lib,
      body,
      info,
      widget,
      stateCls,
      handleCls,
      textCap,
      focusCap,
      overlayCap,
      focusCommand,
      focusPublish,
      prefPublish,
      hasHandle,
      partSelf,
      localConnections,
      globalConnections,
      keyDown,
      keyUp,
      pointerGlobals,
      keyGlobals,
      inputObservers,
      dynamicControlled,
      reachedTasks,
      viewTasks,
      hasCreated,
      hasViewEpoch,
      featureFormatting,
      hostPriv,
      dispatcher,
      retiring,
      observersReady,
      observerCache,
      observeInputs,
      createdFlag,
      viewKey,
      viewMounted,
      beginView,
      endView,
      globalPointer,
      globalKey,
      globalViewId,
      globalAttached,
      detachInputs,
      overlayCtrl,
      textCtrl,
      focusNode,
      roving,
      entryNode,
      syncFocus,
      highlightChanged,
      joined,
      controls,
      controlsField,
      taskGroups,
      fixed,
      fallbackProps,
      fallbackFields,
      fallbackResolvers,
      inputs,
      host,
      lowered,
      capOf,
      roleParts,
    };

    const widgetClass = buildWidgetClass(ctx);
    const { handleMembers, partTypes } = buildHandleDecls(ctx);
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
    const { build, painters, shownPart, controlTargets } = buildViewAndMethod(ctx);
    const stateClass = buildStateClass(
      ctx,
      build,
      { shownPart, controlTargets },
      partTypes,
      partCallbacks
    );

    const bodyDecls: Decl[] = [widgetClass, stateClass, ...painters];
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
    if (lowered.casts) flags.emitsCasts = true;
    return bodyDecls;
  };

  const bodyDecls = allBodies.flatMap(lowerBody);

  // Nominal Context keys: marker classes and top-level ProtoContextKey constants.
  const contextDecls: Decl[] = [];
  for (const key of contextKeys)
    contextDecls.push(...contextKeyDecls({ ...key, name: key.constName }, sharedData, useSupport));
  const partDecls = declarations.decls((t) => sharedData.type(t));

  return {
    ...(flags.emitsCasts
      ? {
          header: [
            'Preserve explicit union casts; Dart can narrow some branches more than the IR.',
            'ignore_for_file: unnecessary_cast',
          ],
        }
      : {}),
    imports: [
      ...(flags.usesGestures ? [{ uri: 'package:flutter/gestures.dart' }] : []),
      ...(flags.usesMaterial
        ? [{ uri: 'package:flutter/material.dart', ...(prefix ? { as: prefix } : {}) }]
        : []),
      ...(flags.usesSemantics ? [{ uri: 'package:flutter/semantics.dart' }] : []),
      ...(flags.usesServices ? [{ uri: 'package:flutter/services.dart' }] : []),
      ...(!flags.usesMaterial
        ? [{ uri: 'package:flutter/widgets.dart', ...(prefix ? { as: prefix } : {}) }]
        : []),
      ...(flags.usesSupport ? [{ uri: support }] : []),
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
