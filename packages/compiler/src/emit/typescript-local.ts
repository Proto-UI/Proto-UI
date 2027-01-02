/** Complete native TypeScript modules for the checked local component slice. */
import ts from 'typescript';
import { capabilityOf, hasSlot, type ValueType } from '../ir.ts';
import { affectedObservers, buttonCommit } from '../middle/body-facts.ts';
import type { BodyAnalysis, LoweredUnit } from '../middle.ts';
import type { SharedModules } from '../shared-declarations.ts';
import type { SharedFunctions } from '../shared-functions.ts';
import type { EsmExternBindings } from '../targets/extern-bindings.ts';
import {
  hasElementActivate,
  localModuleBlocker,
  needsOwnerLease,
  ownsPublicInstance,
} from '../targets/typescript-admission.ts';
import { reject, unsupportedHostName } from '../targets/validate.ts';
import { ImportBag, IDENT_RE } from './names.ts';
import { identifier as id, sourceFile } from './typescript-ast.ts';
import { lowerDataDeclarations, moduleValueReader, tsTypeNode } from './typescript-data.ts';
import { bindTaskExterns, moduleExports, type StyleTokensOutput } from './typescript-extern.ts';
import { controlledInputs, domInputGroups, inputCell, projectsInputs } from './typescript-input.ts';
import {
  emitPartRelationsAndControlLabel,
  emitViewAttachBindings,
} from './typescript-local/capabilities-attach.ts';
import {
  buildViewLifecycle,
  initPublicCapabilityControllers,
  initSharedCapabilityState,
  setupNativeControl,
} from './typescript-local/capabilities-controls.ts';
import {
  emitScrollGeometryEffects,
  setupGeometryAndFollowers,
} from './typescript-local/capabilities-geometry.ts';
import {
  setupMaterialSurface,
  setupOverlayAndComposite,
} from './typescript-local/capabilities-overlay-material.ts';
import { emitPureFunctionDeclarations } from './typescript-local/expressions.ts';
import { initAnatomySetup, initInputsAndContexts } from './typescript-local/inputs-and-contexts.ts';
import {
  contextValue,
  emitPartAliases,
  familyNames,
  moduleData,
  moduleNames,
  partsInterface,
} from './typescript-local/module-declarations.ts';
import {
  emitInputObserversAndPublication,
  emitStateAndPublicationCells,
} from './typescript-local/state-and-observers.ts';
import {
  createPublishSegment,
  emitOwnedTasks,
  emitProjectionsActionsAndHandle,
} from './typescript-local/tasks-and-actions.ts';
import {
  type DeclarationBinding,
  type LocalHost,
  type LocalHostBinding,
  type LocalHostContext,
  type LowerBodyContext,
  type LowerLocalBodyInput,
  type ModuleAnatomyFamily,
  type NativeContextProvider,
  type NativeContextRead,
  type NativeInput,
  type NativePortalView,
  type NativeSignal,
  type RenderInputs,
} from './typescript-local/types.ts';
import { assembleComponentModule, lowerViewTree } from './typescript-local/views.ts';

export type {
  DeclarationBinding,
  LocalHost,
  LocalHostBinding,
  LocalHostContext,
  NativeContextProvider,
  NativeContextRead,
  NativeInput,
  NativePortalView,
  NativeSignal,
  RenderInputs,
};

export function lowerLocalModule(
  unit: LoweredUnit,
  bindHost: LocalHostBinding,
  options: {
    validate?: (ir: LoweredUnit['ir'], analysis: BodyAnalysis) => void;
    bindings?: EsmExternBindings;
    identifierExports?: boolean;
    publicName?: string;
    localName?: string;
    trustedHostTypes?: boolean;
    reservedGlobals?: readonly string[];
    shared?: SharedModules;
    sharedFunctions?: SharedFunctions;
    styleTokens?: StyleTokensOutput;
  } = {}
): ts.SourceFile {
  const ir = unit.ir;
  const blocker = localModuleBlocker(unit);
  if (blocker)
    reject(
      'host-lowering',
      ir.source,
      `The ${unit.target} target does not lower this component yet: ${blocker}.`,
      [ir.id]
    );
  const names = moduleNames(options.reservedGlobals);
  const imports = new ImportBag(names);
  const declarations: ts.Statement[] = [];
  const claim = moduleExports(unit);
  const componentBodies = [ir, ...ir.components];
  const components = componentBodies.map((body) => {
    const component =
      body === ir
        ? ir
        : ({
            ...body,
            version: ir.version,
            ...(ir.families ? { families: ir.families } : {}),
            types: ir.types,
            keys: ir.keys,
            externs: ir.externs,
            components: [],
          } satisfies LoweredUnit['ir']);
    const info = unit.bodies.get(body.id)!;
    options.validate?.(component, info);
    const publicName = body === ir ? (options.publicName ?? ir.name) : body.name;
    if (!IDENT_RE.test(publicName))
      unsupportedHostName(
        unit.target,
        publicName,
        body.source,
        'A component export requires a native identifier.',
        [body.id]
      );
    // An accessible, labelling, anatomy, or preferences root keeps the shared press recognizer and its eligibility.
    const click =
      body.capabilities.some((cap) => cap.kind === 'anatomy' || cap.kind === 'trigger') ||
      capabilityOf(body.capabilities, 'accessible') ||
      capabilityOf(body.capabilities, 'control-label') ||
      capabilityOf(body.capabilities, 'focus') ||
      capabilityOf(body.capabilities, 'preferences') ||
      capabilityOf(body.capabilities, 'material') ||
      capabilityOf(body.capabilities, 'overlay') ||
      capabilityOf(body.capabilities, 'scroll') ||
      // The native click of a drag would still commit the press.
      capabilityOf(body.capabilities, 'axis')?.policies?.activation === 'directional'
        ? undefined
        : buttonCommit(component);
    const inputGroups = !click && body.connections ? domInputGroups(body.connections) : undefined;
    if (inputGroups && inputGroups.size !== body.connections?.length) names.take('globalThis');

    // Reserve exported bindings before allocating module keys or private locals.
    const resetCmd = capabilityOf(body.capabilities, 'file-picker')?.meta?.reset;
    const textMeta = capabilityOf(body.capabilities, 'text-control')?.meta;
    const focusCap = capabilityOf(body.capabilities, 'focus');
    const focusCmd = focusCap?.meta?.command;
    const blurCmd = focusCap?.meta?.blurCommand;
    const hasHandle = Boolean(
      body.projections.length ||
      body.actions.length ||
      resetCmd ||
      textMeta?.reset ||
      textMeta?.select ||
      focusCmd ||
      blurCmd
    );
    const propsName = names.take(`${publicName}Props`);
    const handleTypeName = hasHandle ? names.take(`${publicName}Handle`) : '';
    const projectionName = hasHandle ? names.take(`${publicName}Projection`) : '';
    const localName = names.take((body === ir ? options.localName : undefined) ?? publicName);
    const hasChildren = hasSlot(body.view);
    const props = names.take(
      hasChildren || body.props.length || info.reservedProps.length ? 'props' : '_props'
    );
    const isPublicModule = ownsPublicInstance(unit, body);
    const hasOwnerLease = isPublicModule && needsOwnerLease(body);
    const hasFallback = component.props.some((prop) => !!prop.empty);
    const host = bindHost({
      names,
      imports,
      declarations,
      localName,
      authoredName: body.name,
      propsName,
      props,
      hasChildren,
      hasEvents: Boolean(click || hasElementActivate(body)),
      hasOwner: hasOwnerLease,
      needsRetentionMarker: hasHandle || body.tasks.length > 0,
      hasAuthoredRetirement: Boolean(body.unmounted?.length || body.beforeDispose?.length),
      hasFallback,
      providesInputs: body.provides.some(({ fn }) => info.behaviors.get(fn)!.readsInputs),
      projectsInputs: !inputCell(info) && projectsInputs(component, info),
      trustedHostTypes: options.trustedHostTypes ?? false,
      scrolls: body.capabilities.some(({ kind }) => kind === 'scroll'),
      callerClass:
        options.styleTokens === 'attribute' && body.view.kind === 'element' && !info.hostRoot,
    });
    return {
      ir: component,
      info,
      publicName,
      propsName,
      handleTypeName,
      projectionName,
      localName,
      host,
      click,
      inputGroups,
      isPublicModule,
      hasOwnerLease,
      hasFallback,
      hasHandle,
    };
  });
  if (
    components.some(
      ({ ir: body, host }) => capabilityOf(body.capabilities, 'material') && !host.viewCommit
    )
  )
    throw new TypeError('A material root needs a host that commits its view.');
  const root = components[0]!;
  const { data, typeOf, readValue } = moduleData(ir, names, imports);
  const externs = bindTaskExterns(
    unit,
    data,
    names,
    imports,
    options.bindings,
    claim,
    options.identifierExports
  );
  for (const {
    ir: component,
    publicName,
    propsName,
    host,
    hasHandle,
    handleTypeName,
    projectionName,
  } of components) {
    claim(publicName, component.id, component.source);
    if (host.inputAbsence === 'own-property') claim(propsName, component.id, component.source);
    if (hasHandle) {
      claim(handleTypeName, component.id, component.source);
      claim(projectionName, component.id, component.source);
    }
  }
  const usedKeys = new Set(
    [ir, ...ir.components].flatMap((body) => [
      ...body.consumes.map((item) => item.key),
      ...body.provides.map((item) => item.key),
    ])
  );
  const contextKeys = new Map<string, ts.Expression>();
  for (const key of ir.keys) {
    if (key.exportName === undefined && !usedKeys.has(key.binding.id)) continue;
    const module = options.shared?.get(key.binding.id);
    contextKeys.set(
      key.binding.id,
      root.host.contextKey(
        key,
        contextValue(key, { data, typeOf, readValue }),
        module && imports.add(module, key.binding.name)
      )
    );
  }
  const anatomyFamilies = new Map<string, ModuleAnatomyFamily>();
  const anatomyDeclarations: ts.Statement[] = [];
  for (const family of ir.families ?? []) {
    if (!root.host.anatomy) throw new TypeError('Expected an admitted native anatomy host.');
    const module = options.shared?.get(family.id);
    const { parts, domain } = familyNames(family);
    const table = module ? imports.add(module, parts, parts, true) : names.take(parts);
    const channelName = module ? imports.add(module, domain) : names.take(domain);
    const slot = `part_${family.id.replace(/[^a-zA-Z0-9_]/g, '_')}`;
    const channel = root.host.anatomy.family(table, channelName, module !== undefined);
    if (!module) anatomyDeclarations.push(partsInterface(family, table, typeOf, imports));
    anatomyFamilies.set(family.id, { family, table, channel, slot });
  }
  const componentNames = new Map(components.map(({ ir: comp, localName }) => [comp.id, localName]));
  const childBodies = new Map(components.map(({ ir: comp }) => [comp.id, comp]));
  const bodies = components.map((component) =>
    lowerLocalBody({
      ...component,
      unit,
      names,
      imports,
      data,
      externs,
      contextKeys,
      anatomyFamilies,
      componentNames,
      childBodies,
      trustedHostTypes: options.trustedHostTypes ?? false,
      sharedFunctions: options.sharedFunctions,
      styleKey: options.styleTokens === 'attribute' ? 'data-pui-style' : 'className',
    })
  );
  const partAliases = emitPartAliases(ir, data, anatomyFamilies, imports);
  const hostDeclarations = components.flatMap(({ host }) => host.declarations?.() ?? []);
  return sourceFile(
    [
      ...imports.declarations(),
      ...anatomyDeclarations,
      ...declarations,
      ...hostDeclarations,
      ...lowerDataDeclarations(data),
      ...partAliases,
      ...externs.declarations,
      ...bodies.flat(),
    ],
    `${root.publicName}${unit.description.fileExtension}`
  );
}

function createBodyContext(input: LowerLocalBodyInput): LowerBodyContext {
  const { ir, unit, info, host, isPublicModule, names, imports, data } = input;
  const publicOwner = isPublicModule ? host.publicOwner : undefined;
  const focus = capabilityOf(ir.capabilities, 'focus');
  const focusRovingCap = capabilityOf(ir.capabilities, 'focusRoving');
  const captureInRender = !publicOwner && host.inputAbsence === 'defined-value';
  const scroll = capabilityOf(ir.capabilities, 'scroll');
  // A surface with one axis that nobody reads or moves only needs its anchor.
  const scrollSurface = Boolean(
    scroll &&
    scroll.mode !== 'both' &&
    (!scroll.mode ||
      scroll.policies?.projection ||
      scroll.meta?.publish ||
      scroll.meta?.follow ||
      [...info.behaviors.values()].some(
        (facts) => facts.capOps.has('scroll.moveTo') || facts.capOps.has('scroll.reveal')
      ))
  );
  const scrollGeometryName =
    scroll && scroll.mode !== 'both' && (!scrollSurface || capabilityOf(ir.capabilities, 'window'))
      ? names.take('$geometry')
      : undefined;
  const scrollRenderName = scrollGeometryName ? names.take('$rendered') : undefined;
  const windowCap = capabilityOf(ir.capabilities, 'window');
  const windowName = windowCap ? names.take('$window') : undefined;
  const windowRequestName = windowCap ? names.take('$windowRequest') : undefined;
  const windowRenderRequestName =
    windowCap && host.dynamicGeometryRevision ? names.take('$req') : windowRequestName;
  const windowRenderItem =
    info.rendersWindow && host.windowRenderItem ? host.windowRenderItem() : undefined;
  if (info.rendersWindow && !windowRenderItem)
    reject(
      'host-lowering',
      windowCap?.source ?? ir.source,
      `${unit.description.name} host binding has no window materializer input.`,
      [ir.id]
    );

  const typeOf = (type: ValueType) => tsTypeNode(data, type);
  const support = (name: string) =>
    id(imports.add('@proto.ui/compiler/support/values', name, name));
  const readValue = moduleValueReader(data, support);
  const actions = (name: string, typeOnly = false) =>
    id(imports.add('@proto.ui/compiler/support/actions', name, name, typeOnly));
  const anatomySupport = (name: string, typeOnly = false) =>
    id(imports.add('@proto.ui/compiler/support/anatomy', name, name, typeOnly));

  const functions = new Map(
    ir.behaviors
      .filter((fn) => info.reachedBehaviors.has(fn.binding.id))
      .map((fn) => [fn.binding.id, fn])
  );
  const fnNames = new Map(
    [...functions]
      .filter(([key]) => !info.inlinedPureBehaviors.has(key))
      .map(([key, fn]) => {
        const shared = input.sharedFunctions?.get(key);
        return [
          key,
          shared
            ? imports.add(shared.specifier, shared.exportName, shared.exportName)
            : names.take(fn.binding.name),
        ];
      })
  );
  const grouped = new Set(isPublicModule ? info.publicationCells.flat() : []);
  const joined = inputCell(info);
  const dynamic = controlledInputs(ir, info);
  const fixed = ir.props.filter((prop) => prop.controlMode === 'fixed-instance');
  const { hasFallback } = input;
  const admitsInputs = fixed.length > 0 || hasFallback;
  const prevInput = hasFallback ? id(names.take('$prev')) : undefined;
  const published =
    (dynamic.size || admitsInputs) && host.inputAbsence === 'own-property'
      ? id(names.take('$published'))
      : undefined;
  const inputObservers = publicOwner
    ? affectedObservers(info.observers, info.inputPublication.bindings)
    : [];
  const observedReads = new Set(
    inputObservers.flatMap(({ watched }) =>
      watched.flatMap((key) => [...info.observers.reads.get(key)!])
    )
  );
  const providerReads = ir.provides.map(({ fn }) => info.behaviors.get(fn)!.reads);

  const emptyExpr = id('undefined');
  return {
    ...input,
    publicOwner,
    focus,
    focusRovingCap,
    captureInRender,
    scroll,
    scrollSurface: scrollSurface ? id(names.take('$scroll')) : undefined,
    scrollGeometryName,
    scrollRenderName,
    windowCap,
    windowName,
    windowRequestName,
    windowRenderRequestName,
    windowRenderItem,
    windowRefresh: undefined,
    typeOf,
    support,
    readValue,
    actions,
    anatomySupport,
    functions,
    fnNames,
    synchronousNames: new Map(
      ir.actions
        .filter((action) => action.convention === 'synchronous')
        .map((action) => [action.name, names.take(`$method_${action.name}`)])
    ),
    grouped,
    joined,
    dynamic,
    fixed,
    admitsInputs,
    prevInput,
    published,
    inputObservers,
    observedReads,
    providerReads,
    fields: new Map(),
    inputs: [],
    inputReads: new Map(),
    controlledNames: new Map(),
    inputPlaces: new Map(),
    hasTrigger: false,
    triggerParentKey: undefined,
    reservedProps: new Map(),
    material: undefined,
    materialRules: [],
    preferenceSourceRaw: undefined,
    materialProviderRaw: undefined,
    hasReservedInputs: false,
    liveHostInputs: false,
    renderInputs: '',
    signals: new Map(),
    current: '',
    listeners: [],
    readsListener: false,
    styleProjection: () => emptyExpr,
    contexts: [],
    bindings: [],
    captured: () => [],
    live: new Map(),
    rendered: new Map(),
    resolved: new Set(),
    contextReads: [],
    sources: [],
    observedValues: [],
    observedContexts: new Map(),
    watching: [],
    logicalContexts: new Map(),
    acceptedContexts: new Map(),
    ownerInputs: () => emptyExpr,
    claims: [],
    bodyParts: new Map(),
    surfacesOf: () =>
      ts.factory.createArrowFunction(undefined, undefined, [], undefined, undefined, emptyExpr),
    fnParts: () => [],
    anatomySetup: [],
    declarations: [],
    body: [],
    renderPreamble: [],
    viewGroups: [],
    retire: [],
    initial: '',
    initialRead: undefined,
    reader: undefined,
    admitReader: undefined,
    cells: new Map(),
    inputKey: '$inputs',
    record: () => emptyExpr,
    publish: () => [],
    lifecycle: undefined,
    accepted: new Map(),
    triggerRoute: undefined,
    triggerChild: false,
    triggerLeaf: true,
    hasTriggerChild: false,
    focusTarget: undefined,
    focusRovingProvider: undefined,
    focusRovingMember: undefined,
    presenceProvider: undefined,
    publicHandle: undefined,
    publicAppearance: undefined,
    presenceGate: undefined,
    nativeCap: undefined,
    resetCmd: undefined,
    textResetCmd: undefined,
    textSelectCmd: undefined,
    nativeControlTag: undefined,
    nativeInputType: undefined,
    nativeRealization: undefined,
    signal: '',
    root: '',
    overlay: undefined,
    overlaySurface: undefined,
    overlayRefresh: undefined,
    overlayRefreshSetup: undefined,
    overlayOpen: undefined,
    overlayWrap: undefined,
    accessible: undefined,
    label: undefined,
    partRelationsName: undefined,
    rootDisabled: [],
  };
}

function lowerLocalBody(input: LowerLocalBodyInput): readonly ts.Statement[] {
  const ctx = createBodyContext(input);
  initInputsAndContexts(ctx);
  initAnatomySetup(ctx);
  emitPureFunctionDeclarations(ctx);
  emitStateAndPublicationCells(ctx);
  initSharedCapabilityState(ctx);

  if (ctx.publicOwner && ctx.hasOwnerLease) {
    const controllers = initPublicCapabilityControllers(ctx);
    emitInputObserversAndPublication(ctx);
    const nativeControl = setupNativeControl(ctx);
    const geometryResult = setupGeometryAndFollowers(ctx);
    const publishSegment = createPublishSegment(
      ctx,
      nativeControl.syncNativeControl,
      geometryResult.viewPublisher,
      geometryResult.publishRoot
    );
    if (geometryResult.positioningCap?.meta?.targetAlignment)
      ctx.targetAlignment = geometryResult.helpers.controller(
        '$alignment',
        'overlay',
        'WebTargetAlignment'
      );
    if (ctx.overlay || ctx.ir.capabilities.some((cap) => cap.kind === 'focusScope'))
      ctx.overlaySurface = id(ctx.names.take('$overlay'));
    if (
      ctx.overlay &&
      ctx.host.viewCommit?.refresh &&
      [...ctx.info.behaviors.values()].some(
        (facts) =>
          facts.capOps.has('overlay.openOverlay') ||
          facts.capOps.has('overlay.close') ||
          facts.capOps.has('overlay.toggle')
      )
    ) {
      const refresh = ctx.host.viewCommit.refresh();
      ctx.overlayRefresh = refresh.trigger;
      ctx.overlayRefreshSetup = refresh.setup;
    }
    const delivery = emitOwnedTasks(ctx, publishSegment);
    setupOverlayAndComposite(ctx, geometryResult);
    emitViewAttachBindings(
      ctx,
      geometryResult.followers,
      nativeControl.nativeControlVar,
      controllers,
      publishSegment
    );
    setupMaterialSurface(ctx, geometryResult.helpers);
    emitProjectionsActionsAndHandle(ctx, {
      delivery,
      publishSegment,
      syncNativeControl: nativeControl.syncNativeControl,
      updateNativeControl: nativeControl.updateNativeControl,
      nativeControlVar: nativeControl.nativeControlVar,
      viewPublisher: geometryResult.viewPublisher,
      publishRoot: geometryResult.publishRoot,
    });
    for (const follower of geometryResult.followers) ctx.body.push(...follower.commit());
  }

  emitPartRelationsAndControlLabel(ctx);
  buildViewLifecycle(ctx);
  emitScrollGeometryEffects(ctx);
  const rootView = lowerViewTree(ctx);
  return assembleComponentModule(ctx, rootView);
}
