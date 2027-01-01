/**
 * Per-component Flutter lowering: feature facts, private member names, DartHost bindings, and
 * widget/State/Handle class assembly for one component body.
 */
import type { CapabilityKind, ComponentBody, ComponentIR } from '../../ir.ts';
import { affectedObservers } from '../../middle/body-facts.ts';
import type { BodyAnalysis } from '../../middle.ts';
import { NameAllocator } from '../../emit/names.ts';
import type { Decl, Expr, Stmt, Type } from '../../emit/dart-ast.ts';
import { lowerDartBody, type DartHost } from '../../emit/dart-local.ts';
import { eventPropName } from '../../targets/host-props.ts';
import { camelCase } from '../flutter-parts.ts';
import {
  bin,
  call,
  findCapOf,
  member,
  name,
  type FlutterBodyContext,
  type FlutterImportFlags,
  type FlutterLibraryContext,
  type JoinedFamily,
} from './ast.ts';
import { buildStateClass } from './state-class.ts';
import { buildViewAndMethod } from './view-and-capabilities.ts';
import { buildHandleDecls, buildWidgetClass } from './widget-and-handle.ts';
import type { FlutterLibrarySetup } from './library-setup.ts';

interface BodyFeatures {
  readonly widget: string;
  readonly stateCls: string;
  readonly handleCls: string;
  readonly capOf: FlutterBodyContext['capOf'];
  readonly textCap: FlutterBodyContext['textCap'];
  readonly focusCap: FlutterBodyContext['focusCap'];
  readonly overlayCap: FlutterBodyContext['overlayCap'];
  readonly axisCap: FlutterBodyContext['axisCap'];
  readonly focusCommand: string | undefined;
  readonly blurCommand: string | undefined;
  readonly focusPublish: string | undefined;
  readonly prefPublish: FlutterBodyContext['prefPublish'];
  readonly hasHandle: boolean;
  readonly partSelf: FlutterBodyContext['partSelf'];
  readonly localConnections: FlutterBodyContext['localConnections'];
  readonly globalConnections: FlutterBodyContext['globalConnections'];
  readonly keyDown: FlutterBodyContext['keyDown'];
  readonly keyUp: FlutterBodyContext['keyUp'];
  readonly pointerGlobals: FlutterBodyContext['pointerGlobals'];
  readonly keyGlobals: FlutterBodyContext['keyGlobals'];
  readonly inputObservers: FlutterBodyContext['inputObservers'];
  readonly watchedInputs: string[];
  readonly dynamicControlled: FlutterBodyContext['dynamicControlled'];
  readonly reachedTasks: FlutterBodyContext['reachedTasks'];
  readonly viewTasks: FlutterBodyContext['viewTasks'];
  readonly hasCreated: boolean;
  readonly hasViewEpoch: boolean;
  readonly hasDispatcher: boolean;
  readonly featureFormatting: boolean;
  readonly needsRetiring: boolean;
}

interface BodyPrivates {
  readonly hostPriv: FlutterBodyContext['hostPriv'];
  readonly dispatcher: FlutterBodyContext['dispatcher'];
  readonly retiring: FlutterBodyContext['retiring'];
  readonly observersReady: FlutterBodyContext['observersReady'];
  readonly observerCache: FlutterBodyContext['observerCache'];
  readonly observeInputs: FlutterBodyContext['observeInputs'];
  readonly createdFlag: FlutterBodyContext['createdFlag'];
  readonly viewKey: FlutterBodyContext['viewKey'];
  readonly viewMounted: FlutterBodyContext['viewMounted'];
  readonly beginView: FlutterBodyContext['beginView'];
  readonly endView: FlutterBodyContext['endView'];
  readonly globalPointer: FlutterBodyContext['globalPointer'];
  readonly globalKey: FlutterBodyContext['globalKey'];
  readonly globalViewId: FlutterBodyContext['globalViewId'];
  readonly globalAttached: FlutterBodyContext['globalAttached'];
  readonly detachInputs: FlutterBodyContext['detachInputs'];
  readonly axisCtrl: FlutterBodyContext['axisCtrl'];
  readonly textCtrl: FlutterBodyContext['textCtrl'];
  readonly focusNode: FlutterBodyContext['focusNode'];
  readonly requestFocus: string;
  readonly asked: FlutterBodyContext['asked'];
  readonly roving: FlutterBodyContext['roving'];
  readonly entryNode: FlutterBodyContext['entryNode'];
  readonly syncFocus: FlutterBodyContext['syncFocus'];
  readonly highlightChanged: FlutterBodyContext['highlightChanged'];
  readonly joined: FlutterBodyContext['joined'];
  readonly familyOf: (id: string) => JoinedFamily;
  readonly familyParts: FlutterBodyContext['familyParts'];
  readonly roleParts: FlutterBodyContext['roleParts'];
  readonly controls: FlutterBodyContext['controls'];
  readonly controlsField: FlutterBodyContext['controlsField'];
  readonly taskGroups: FlutterBodyContext['taskGroups'];
  readonly fixed: FlutterBodyContext['fixed'];
  readonly fallbackProps: FlutterBodyContext['fallbackProps'];
  readonly fallbackFields: FlutterBodyContext['fallbackFields'];
  readonly fallbackResolvers: FlutterBodyContext['fallbackResolvers'];
  readonly inputs: FlutterBodyContext['inputs'];
}

function collectBodyFeatures(
  body: ComponentBody,
  info: BodyAnalysis,
  flags: FlutterImportFlags,
  families: ComponentIR['families']
): BodyFeatures {
  const widget = body.name,
    stateCls = `${widget}State`,
    handleCls = `${widget}Handle`;
  const capOf = <K extends CapabilityKind>(kind: K) => findCapOf(body, kind);
  const textCap = capOf('text-control');
  const focusCap = capOf('focus');
  const overlayCap = capOf('overlay');
  const axisCap = capOf('axis');
  const prefCap = capOf('preferences');
  const focusCommand =
    typeof focusCap?.meta?.command === 'string' ? focusCap.meta.command : undefined;
  const blurCommand =
    typeof focusCap?.meta?.blurCommand === 'string' ? focusCap.meta.blurCommand : undefined;
  const focusPublish =
    typeof focusCap?.meta?.publish === 'string' ? focusCap.meta.publish : undefined;
  const textCommand = textCap?.meta?.reset ?? textCap?.meta?.select;
  const prefPublish =
    prefCap && typeof prefCap.meta?.publish === 'string' && Array.isArray(prefCap.meta.items)
      ? {
          fn: prefCap.meta.publish,
          keys: (prefCap.meta.items as { key?: string }[])
            .map((item) => item.key ?? '')
            .filter(Boolean),
        }
      : undefined;
  const hasHandle =
    body.projections.length + body.actions.length > 0 ||
    Boolean(focusCommand) ||
    Boolean(blurCommand) ||
    Boolean(textCommand);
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
  const pressFacts = localConnections.some((c) => c.event === 'press.commit' && c.payload);
  if (keyDown.length || keyUp.length || keyGlobals.length || pressFacts) flags.usesServices = true;
  if (pointerGlobals.length) flags.usesGestures = true;

  const inputObservers = affectedObservers(info.observers, info.inputPublication.bindings);
  const watchedInputs = [...new Set(inputObservers.flatMap((observer) => observer.watched))];
  const dynamicControlled = info.inputPublication.controlled;
  const reachedTasks = body.tasks.filter((task) => info.reachedBehaviors.has(task.fn));
  const viewTasks = reachedTasks.filter((task) => task.lifetime === 'view');
  const hasCreated = body.created.length > 0;
  const hasViewEpoch =
    (body.mounted?.length ?? 0) > 0 ||
    (body.updated?.length ?? 0) > 0 ||
    (body.unmounted?.length ?? 0) > 0 ||
    globalConnections.length > 0 ||
    viewTasks.length > 0;
  const featureDispatcher =
    watchedInputs.length > 0 ||
    info.observers.observers.length > 0 ||
    hasViewEpoch ||
    reachedTasks.length > 0;
  // A part may call this one while the tree is locked. The dispatcher holds the call.
  const takesPartCalls = body.capabilities.some(
    ({ kind, meta }) =>
      kind === 'anatomy' &&
      families?.find(({ id }) => id === meta?.family)?.roles.find(({ name: n }) => n === meta?.role)
        ?.actions.length
  );
  // A committed effect needs the dispatcher. So does an entry that a host callback can re-enter.
  const hasDispatcher =
    reachedTasks.length > 0 ||
    info.commitsEffects ||
    takesPartCalls ||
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
      Boolean(blurCommand) ||
      Boolean(textCap) ||
      Boolean(focusCap)) &&
    (body.actions.length > 0 ||
      Boolean(focusCommand) ||
      Boolean(blurCommand) ||
      globalConnections.length > 0 ||
      hasRenderedCommit);
  return {
    widget,
    stateCls,
    handleCls,
    capOf,
    textCap,
    focusCap,
    overlayCap,
    axisCap,
    focusCommand,
    blurCommand,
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
    watchedInputs,
    dynamicControlled,
    reachedTasks,
    viewTasks,
    hasCreated,
    hasViewEpoch,
    hasDispatcher,
    featureFormatting,
    needsRetiring,
  };
}

function allocateBodyPrivates(
  body: ComponentBody,
  info: BodyAnalysis,
  features: BodyFeatures,
  lib: FlutterLibraryContext
): BodyPrivates {
  const {
    capOf,
    textCap,
    focusCap,
    overlayCap,
    focusPublish,
    globalConnections,
    pointerGlobals,
    keyGlobals,
    watchedInputs,
    reachedTasks,
    hasCreated,
    hasViewEpoch,
    hasDispatcher,
    needsRetiring,
  } = features;
  const { unit, declarations } = lib;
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
  const axisCtrl = features.axisCap ? takePriv('axis') : '';
  const textCtrl = textCap ? takePriv('textCtrl') : '';
  const focusNode = focusCap ? takePriv('focusNode') : '';
  const requestFocus =
    focusCap && [...info.behaviors.values()].some((facts) => facts.capOps.has('focus.focusSelf'))
      ? takePriv('requestFocus')
      : '';
  const roving = capOf('focusRoving') ? takePriv('roving') : '';
  const entryCap = capOf('focusEntry');
  const entryNode =
    entryCap?.policies?.fallback !== 'none' && entryCap?.policies?.strategy === 'descendant-first'
      ? takePriv('entryNode')
      : '';
  const syncFocus = focusPublish ? takePriv('syncFocus') : '';
  const commits = (op: string) =>
    [...info.behaviors.values()].some((facts) => facts.capOps.has(op));
  const asked = new Map<string, string>();
  if (['enter', 'leave', 'complete'].some((op) => commits(`presence.${op}`)))
    asked.set('presence', takePriv('presenceControls'));
  if (commits('positioning.targetAlignment')) asked.set('positioning', takePriv('targetAlignment'));
  if (commits('scroll.moveTo') || capOf('scroll')?.meta?.follow)
    asked.set('scroll', takePriv('moves'));
  const highlightChanged = syncFocus ? takePriv('highlightChanged') : '';
  // A part joins its family when some component can look it up, or when it looks parts up itself.
  const joined: JoinedFamily[] = body.capabilities.flatMap((cap) => {
    if (cap.kind !== 'anatomy' || !cap.meta?.role) return [];
    const { family: id, role, subscriptions = [] } = cap.meta;
    const reads =
      subscriptions.length > 0 ||
      info.controlLabel?.pair?.family === id ||
      capOf('overlay')?.meta?.regions?.family === id ||
      capOf('axis')?.meta?.regions?.family === id ||
      capOf('scroll')?.meta?.chrome?.family === id ||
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
  /** The parts of the nearest root, if there is one. */
  const familyParts = (id: string): Expr => {
    const { at, root } = familyOf(id);
    return root ? name(at) : member(name(at), 'maybeParts');
  };
  /** The live parts of one role, if this component has a root. */
  const roleParts = (id: string, role: string): Expr => {
    const { root, family } = familyOf(id);
    return member(familyParts(id), family.roles.get(role)!.member, !root);
  };
  // As on the web, a relation that replaces drops every other one, and the last of those wins.
  const allControls = (capOf('accessible')?.meta?.relations ?? []).map(({ target, mode }) => ({
    target,
    mode,
  }));
  const replacing = allControls.findLast(({ mode }) => mode === 'replace');
  const controls = replacing ? [replacing] : allControls;
  const controlsField = controls.length ? takePriv('controls') : '';
  const taskGroups = new Map(reachedTasks.map((task) => [task.fn, takePriv('tasks')]));

  const fixed = body.props.filter((p) => p.controlMode === 'fixed-instance');
  const fallbackProps = body.props.filter((p) => p.empty);
  const fallbackFields = new Map(fallbackProps.map((p) => [p.name, takePriv(`prop_${p.name}`)]));
  const fallbackResolvers = new Map(
    fallbackProps.map((p) => [p.name, takePriv(`resolve_${p.name}`)])
  );
  const inputs = fixed.length ? '_inputs' : 'widget';
  return {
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
    axisCtrl,
    textCtrl,
    focusNode,
    requestFocus,
    asked,
    roving,
    entryNode,
    syncFocus,
    highlightChanged,
    joined,
    familyOf,
    familyParts,
    roleParts,
    controls,
    controlsField,
    taskGroups,
    fixed,
    fallbackProps,
    fallbackFields,
    fallbackResolvers,
    inputs,
  };
}

function buildBodyDartHost(
  body: ComponentBody,
  features: BodyFeatures,
  privates: BodyPrivates,
  setup: FlutterLibrarySetup
): DartHost {
  const { useSupport, externNames } = setup;
  const { partSelf, hasDispatcher, featureFormatting } = features;
  const {
    dispatcher,
    retiring,
    observerCache,
    roving,
    familyOf,
    taskGroups,
    fallbackFields,
    inputs,
  } = privates;
  const host: DartHost = {
    ...(privates.requestFocus ? { requestFocus: privates.requestFocus } : {}),
    asked: (cap) => name(privates.asked.get(cap)!),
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
    idOfSelf: (id) => {
      const own = familyOf(id);
      const parts = member(
        own.root ? name(own.at) : member(name(own.at), 'maybeParts'),
        own.role.member,
        !own.root
      );
      const ownId = call(member(parts, 'idOfSelf'), [partSelf()]);
      return own.root ? ownId : bin('??', ownId, { kind: 'string', value: '' });
    },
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
  return host;
}

function buildBodyContext(
  setup: FlutterLibrarySetup,
  body: ComponentBody,
  info: BodyAnalysis,
  features: BodyFeatures,
  privates: BodyPrivates,
  host: DartHost
): FlutterBodyContext {
  const { lib } = setup;
  const { unit, topReserved, sharedData } = lib;
  const {
    hostPriv,
    fixed,
    inputs,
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
    axisCtrl,
    textCtrl,
    focusNode,
    roving,
    entryNode,
    asked,
    syncFocus,
    highlightChanged,
    joined,
    familyParts,
    roleParts,
    controls,
    controlsField,
    taskGroups,
    fallbackProps,
    fallbackFields,
    fallbackResolvers,
  } = privates;
  const {
    widget,
    stateCls,
    handleCls,
    capOf,
    textCap,
    focusCap,
    overlayCap,
    axisCap,
    focusCommand,
    blurCommand,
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
  } = features;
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
    axisCap,
    focusCommand,
    blurCommand,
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
    axisCtrl,
    textCtrl,
    focusNode,
    roving,
    entryNode,
    asked,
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
    familyParts,
    roleParts,
  };
  return ctx;
}

function buildBodyDeclarations(ctx: FlutterBodyContext): Decl[] {
  const { body, stateCls, handleCls, hasHandle, joined, lowered } = ctx;
  const { flags } = ctx.lib;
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
        {
          kind: 'ctor',
          selector: '_',
          params: [{ name: '_state', formal: 'this' }],
        },
        undefined,
        { kind: 'field', final: true, type: { name: stateCls }, name: '_state' },
        ...handleMembers.flatMap((m) => [undefined, m]),
      ],
    });
  if (lowered.casts) flags.emitsCasts = true;
  return bodyDecls;
}

export function lowerFlutterBody(setup: FlutterLibrarySetup, body: ComponentBody): Decl[] {
  const { lib } = setup;
  const { unit, flags } = lib;
  const info = unit.bodies.get(body.id)!;
  const features = collectBodyFeatures(body, info, flags, unit.ir.families);
  const privates = allocateBodyPrivates(body, info, features, lib);
  const host = buildBodyDartHost(body, features, privates, setup);
  const ctx = buildBodyContext(setup, body, info, features, privates, host);
  return buildBodyDeclarations(ctx);
}
