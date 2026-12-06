import { bindSiteSelectDismissal } from '../site-select-dismissal';
import {
  assertDemoSpec,
  type DemoBoxAttrs,
  type DemoChild,
  type DemoNode,
  type DemoSetupContext,
  type DemoSpec,
} from './demo-types';
import { assertReservedRefsAvailable, createChildSandbox } from './projection-child-sandbox';
import {
  CONTENT_REF,
  CONTROL_REFS,
  PROJECTION_FOCUS_KEYS,
  SCOPE_REF,
  assertControl,
  callbackValue,
  createRuntimeTabsControl,
  createSelectControl,
  eventValue,
  triggerAppearance,
  type ProjectionCompositionControls,
  type ProjectionControlConfig,
  type ProjectionControlId,
  type ProjectionControlOption,
  type ProjectionFocusKey,
} from './projection-controls';
import {
  PROJECTION_FAMILY_MANIFESTS,
  resolveProjectionPart,
  resolveProjectionSelectParts,
  type ProjectionComponentId,
  type ProjectionFamilyId,
  type ProjectionFamilyManifest,
} from './projection-families';
import {
  createProjectionSurfaceStamper,
  markerClass,
  observeProjectionSurfaceMarkers,
} from './projection-surface-markers';
import type { ProjectionThemeSurfaceStyle } from './projection-theme';
import {
  cloneProjectedChild,
  copyThemeSurfaceStyle,
  createProjectedProto,
  pushNestedOwnedThemeSurfaces,
  updateRendererThemeSurfaceStyles,
} from './projection-theme-surface';
import type { RuntimeId } from './runtimes/ids';

export { PROJECTION_FOCUS_KEYS };
export type {
  ProjectionCompositionControls,
  ProjectionControlConfig,
  ProjectionControlId,
  ProjectionControlOption,
  ProjectionFocusKey,
};

export type ProjectionContentRecipe = Readonly<{
  id: string;
  prototypeIds: readonly string[];
  rootPrototypeId: string | null;
}>;

export type ProjectionCompositionOptions = Readonly<{
  ownerId: string;
  runtimeId: RuntimeId;
  projectionFamilyId: ProjectionFamilyId;
  generation: number;
  componentId: ProjectionComponentId;
  childDemo: DemoSpec;
  /** Explicit Website-consumer recipe; not a new library/Base guarantee. */
  contentRecipe?: ProjectionContentRecipe;
  controls: ProjectionCompositionControls;
  /** Scope-owned controls to materialize. Defaults to all three controls. */
  controlIds?: readonly ProjectionControlId[];
  /**
   * Consumer-owned theme values. Outermost Proto surfaces carry a copy.
   * Nested surfaces inherit it; a surface that leaves that ancestor is stamped.
   */
  themeSurfaceStyle?: ProjectionThemeSurfaceStyle;
  scopeInlineStyle?: string;
  locked?: boolean;
  /** Host generation gate; independent from physical disabled projection. */
  eventGateOpen?: boolean;
  /**
   * Host-owned seal for the open portals of the generation that is leaving.
   *
   * The switch itself is applied after the control's own close handback, so
   * the outgoing generation's portals must be sealed in the request's own
   * turn. The host owns the whole scope, so it can seal the candidates this
   * composition does not own.
   */
  sealOutgoingPortals?: () => void;
}>;

export type ProjectionComposition = Readonly<{
  demo: DemoSpec;
  setLocked(locked: boolean): void;
  setEventGateOpen(open: boolean): void;
  setThemeSurfaceStyle(themeSurfaceStyle: ProjectionThemeSurfaceStyle): void;
  restoreFocus(focusKey: ProjectionFocusKey): boolean;
}>;

type DemoBoxNode = Extract<DemoNode, { kind: 'box' }>;

export function assertProjectionRecipeClosure(
  node: DemoChild,
  requiredPrototypeIds: readonly string[],
  recipeId: string
): void {
  const actualPrototypeIds = new Set<string>();
  const collect = (child: DemoChild): void => {
    if (typeof child === 'string' || child.kind === 'text') return;
    if (child.kind === 'proto') actualPrototypeIds.add(child.prototypeId);
    if (child.kind === 'box')
      for (const prototypeId of child.dynamicChildren?.prototypeIds ?? [])
        actualPrototypeIds.add(prototypeId);
    for (const nested of child.children ?? []) collect(nested);
  };
  collect(node);

  const required = new Set(requiredPrototypeIds);
  const undeclared = [...actualPrototypeIds].filter((prototypeId) => !required.has(prototypeId));
  if (undeclared.length > 0) {
    throw new Error(
      `[PrototypePreviewer] projection recipe "${recipeId}" uses undeclared Prototype(s): ${undeclared.join(', ')}.`
    );
  }
  const missing = requiredPrototypeIds.filter(
    (prototypeId) => !actualPrototypeIds.has(prototypeId)
  );
  if (missing.length > 0) {
    throw new Error(
      `[PrototypePreviewer] projection recipe "${recipeId}" is incomplete; missing required Prototype(s): ${missing.join(', ')}.`
    );
  }
}

function createCoordinateAttrs(options: ProjectionCompositionOptions): DemoBoxAttrs {
  return {
    'data-projection-owner': options.ownerId,
    'data-projection-family': options.projectionFamilyId,
    'data-projection-runtime': options.runtimeId,
    'data-projection-generation': String(options.generation),
  };
}

export function createProjectionComposition(
  options: ProjectionCompositionOptions
): ProjectionComposition {
  if (!options.ownerId.trim()) {
    throw new Error('[PrototypePreviewer] projection composition requires a stable ownerId.');
  }
  if (!Number.isSafeInteger(options.generation) || options.generation < 1) {
    throw new Error('[PrototypePreviewer] projection composition generation must be positive.');
  }
  assertDemoSpec(options.childDemo);
  assertReservedRefsAvailable(options.childDemo.root);
  const requestedControlIds = options.controlIds ?? (['runtime', 'family', 'component'] as const);
  const controlIds: ProjectionControlId[] = [];
  for (const controlId of requestedControlIds) {
    if (!Object.prototype.hasOwnProperty.call(CONTROL_REFS, controlId)) {
      throw new Error(
        `[PrototypePreviewer] projection composition declares unsupported control "${String(controlId)}".`
      );
    }
    if (!controlIds.includes(controlId)) controlIds.push(controlId);
  }

  const controlValues = {
    runtime: options.runtimeId,
    family: options.projectionFamilyId,
    component: options.componentId,
  } as const;
  for (const controlId of controlIds) {
    assertControl(
      controlId,
      controlValues[controlId],
      options.controls[controlId] as ProjectionControlConfig<string>
    );
  }

  const family = PROJECTION_FAMILY_MANIFESTS[
    options.projectionFamilyId
  ] as ProjectionFamilyManifest;
  const componentFamily = family.families[options.componentId];
  if (!componentFamily) {
    throw new Error(
      `[PrototypePreviewer] projection family ${options.projectionFamilyId} has no component ${options.componentId}.`
    );
  }
  if (options.contentRecipe) {
    const recipe = options.contentRecipe;
    if (
      !recipe.id.trim() ||
      recipe.prototypeIds.some((id) => !id.trim()) ||
      new Set(recipe.prototypeIds).size !== recipe.prototypeIds.length
    ) {
      throw new Error(
        '[PrototypePreviewer] content recipe requires an id and unique nonempty Prototype identities.'
      );
    }
    if (recipe.rootPrototypeId === null && recipe.prototypeIds.length > 0) {
      throw new Error(
        '[PrototypePreviewer] only a native-only content recipe may omit its Prototype root.'
      );
    }
  }
  assertProjectionRecipeClosure(
    options.childDemo.root,
    options.contentRecipe?.prototypeIds ?? componentFamily.recipePrototypeIds,
    options.contentRecipe?.id ?? componentFamily.recipeId
  );
  const allowedPrototypeIds = new Set(
    options.contentRecipe?.prototypeIds ?? componentFamily.recipePrototypeIds
  );
  const componentRootPrototypeId = options.contentRecipe
    ? options.contentRecipe.rootPrototypeId
    : resolveProjectionPart(options.projectionFamilyId, options.componentId, 'root').prototypeId;
  if (componentRootPrototypeId !== null && !allowedPrototypeIds.has(componentRootPrototypeId))
    throw new Error('[PrototypePreviewer] content recipe root must be declared.');
  const coordinateAttrs = createCoordinateAttrs(options);
  const runtimeTabs =
    controlIds.includes('runtime') && options.controls.runtime.presentation === 'tabs';
  const selectParts = resolveProjectionSelectParts(options.projectionFamilyId);
  const tabsParts = Object.fromEntries(
    (runtimeTabs ? (['root', 'list', 'trigger', 'content'] as const) : []).map((partId) => [
      partId,
      resolveProjectionPart(options.projectionFamilyId, 'tabs', partId).prototypeId,
    ])
  ) as Record<'root' | 'list' | 'trigger' | 'content', string>;

  let locked = options.locked === true;
  let eventGateOpen = options.eventGateOpen ?? !locked;
  let controlAcceptanceEpoch = 0;
  let themeSurfaceStyle = options.themeSurfaceStyle
    ? copyThemeSurfaceStyle(options.themeSurfaceStyle)
    : undefined;
  const rendererThemeSurfaceStyle = themeSurfaceStyle ?? {};
  let activeContext: DemoSetupContext | null = null;
  let stampActiveProjectionSurfaces: (() => void) | null = null;
  let applyActiveDynamicTheme: (() => void) | null = null;
  const projectedChild = cloneProjectedChild(
    options.childDemo.root,
    coordinateAttrs,
    rendererThemeSurfaceStyle,
    allowedPrototypeIds,
    componentRootPrototypeId
  );

  const controls = controlIds.map((id) => {
    if (id === 'runtime' && runtimeTabs) {
      return createRuntimeTabsControl({
        runtimeId: options.runtimeId,
        projectionFamilyId: options.projectionFamilyId,
        config: options.controls.runtime,
        tabsParts,
        coordinateAttrs,
        themeSurfaceStyle: rendererThemeSurfaceStyle,
        locked,
      });
    }
    return createSelectControl(
      id,
      controlValues[id],
      options.controls[id] as ProjectionControlConfig<string>,
      selectParts,
      coordinateAttrs,
      rendererThemeSurfaceStyle,
      locked
    );
  });

  const applyLocked = (context: DemoSetupContext): void => {
    const scope = context.refs[SCOPE_REF];
    scope?.setAttribute('data-projection-state', locked ? 'preparing' : 'ready');
    scope?.setAttribute('aria-busy', String(locked));

    for (const id of controlIds) {
      const refs = CONTROL_REFS[id];
      context.refs[refs.box]?.setAttribute('aria-disabled', String(locked));
      // The generation host already owns inertness and the callback event gate.
      // Tabs' disabled input describes unavailable runtimes, not host readiness.
      if (id === 'runtime' && runtimeTabs) continue;
      if (locked) {
        context.api.call(refs.root, 'close', 'projection composition locked');
      }
      context.api.setProps(refs.root, { disabled: locked });
    }
  };

  const setup = (context: DemoSetupContext): (() => void) => {
    if (activeContext) {
      throw new Error('[PrototypePreviewer] projection composition is already mounted.');
    }
    const contentHost = context.refs[CONTENT_REF];
    if (!contentHost) {
      throw new Error('[PrototypePreviewer] projection composition content host is missing.');
    }

    activeContext = context;
    const listeners: Array<Readonly<{ element: HTMLElement; listener: EventListener }>> = [];
    const appearanceCleanups: Array<() => void> = [];
    const document = contentHost.ownerDocument;
    const view = document.defaultView;
    if (!view) {
      activeContext = null;
      throw new Error('[PrototypePreviewer] projection composition document has no window.');
    }
    const ownerMarker = markerClass('owner', options.ownerId);
    const generationMarker = markerClass('generation', String(options.generation));
    const prototypeMarkers = new Map<string, string>();
    for (const prototypeId of new Set([
      ...allowedPrototypeIds,
      ...Object.values(selectParts),
      ...Object.values(tabsParts),
      ...(controlIds.length ? [`${options.projectionFamilyId}-text-root`] : []),
    ])) {
      prototypeMarkers.set(markerClass('prototype', prototypeId), prototypeId);
    }

    const { stamp: stampProjectionSurfaces, clearPreservedThemes } = createProjectionSurfaceStamper(
      {
        document,
        view,
        ownerId: options.ownerId,
        generation: options.generation,
        ownerMarker,
        generationMarker,
        coordinateAttrs,
        prototypeMarkers,
        getThemeSurfaceStyle: () => themeSurfaceStyle,
      }
    );
    stampActiveProjectionSurfaces = stampProjectionSurfaces;

    let stopObservingMarkerChanges = () => {};
    let stopInstanceSubscriptions = () => {};
    let clearDynamicChildren = () => {};
    let childCleanup: void | (() => void) = undefined;
    try {
      for (const id of controlIds) {
        const rootRef = CONTROL_REFS[id].root;
        const element = context.refs[rootRef];
        if (!element) {
          throw new Error(`[PrototypePreviewer] projection ${id} control root is missing.`);
        }
        const trigger = context.refs[CONTROL_REFS[id].trigger];
        if (!trigger) {
          throw new Error(`[PrototypePreviewer] projection ${id} control trigger is missing.`);
        }
        const config = options.controls[id] as ProjectionControlConfig<string>;
        if (!(id === 'runtime' && runtimeTabs) && config.labelPresentation !== 'accessible')
          trigger.setAttribute('aria-label', config.label);
        if (!(id === 'runtime' && runtimeTabs))
          appearanceCleanups.push(
            bindSiteSelectDismissal(context.refs[CONTROL_REFS[id].box]!, (reason) => {
              if (activeContext === context)
                context.api.call(rootRef, 'requestOpen', {
                  open: false,
                  reason,
                  focusReason: 'programmatic',
                });
            })
          );
        if (config.compactTriggerAppearance && !(id === 'runtime' && runtimeTabs)) {
          const compact = view.matchMedia?.('(max-width: 47.999rem)');
          const applyAppearance = () => {
            if (activeContext !== context) return;
            context.api.setProps(CONTROL_REFS[id].trigger, {
              appearance: triggerAppearance(config, selectParts.trigger, compact?.matches),
            });
          };
          applyAppearance();
          compact?.addEventListener('change', applyAppearance);
          appearanceCleanups.push(() => compact?.removeEventListener('change', applyAppearance));
        }

        const handleValueChange = (value: string | undefined) => {
          if (value === undefined) return;
          if (activeContext !== context) return;
          if (locked || !eventGateOpen) return;
          const control = options.controls[id] as ProjectionControlConfig<string>;
          if (!control.options.some((option) => option.value === value && !option.disabled)) return;
          const open = context.api.getExposes(rootRef)?.open as { get(): boolean } | undefined;
          if (open?.get() === false) {
            // A closed Select has no Item close to finish. Enter the switch in
            // this stack so the old generation's portals are locked at once.
            control.onValueChange(value);
            return;
          }
          // The switch is applied after this signal returns, so the outgoing
          // generation's open portals are sealed now. A popup that stays
          // interactive until the deferred switch lands is a reachable stale
          // surface of the generation that is leaving. A selection that
          // repeats the current coordinate leaves the generation in place, so
          // it must not seal anything.
          if (value !== controlValues[id]) options.sealOutgoingPortals?.();
          // Item finishes its public close-on-select and Trigger handback after
          // valueChange returns. Replacing or disabling its owner inside that
          // signal would cancel the close request and lose its focus origin.
          const acceptanceEpoch = controlAcceptanceEpoch;
          queueMicrotask(() => {
            if (
              activeContext !== context ||
              acceptanceEpoch !== controlAcceptanceEpoch ||
              locked ||
              !eventGateOpen
            )
              return;
            control.onValueChange(value);
          });
        };
        if (options.runtimeId === 'wc') {
          // Web Components expose protocol events as bubbling CustomEvents.
          // Do not also install the callback prop or one physical selection
          // could request the next generation twice.
          const listener: EventListener = (event) => {
            if (id === 'runtime' && runtimeTabs && event.target !== element) return;
            handleValueChange(eventValue(event));
          };
          element.addEventListener('valueChange', listener);
          listeners.push({ element, listener });
        } else {
          // Framework Adapters expose protocol events through their native
          // callback channel rather than redispatching DOM CustomEvents.
          context.api.setProps(rootRef, {
            onValueChange: (detail: unknown) => handleValueChange(callbackValue(detail)),
          });
        }
      }

      const sandbox = createChildSandbox({
        context,
        contentHost,
        isCurrent: () => activeContext === context,
        coordinateAttrs,
        allowedPrototypeIds,
        componentRootPrototypeId,
        getThemeSurfaceStyle: () => themeSurfaceStyle,
        stampProjectionSurfaces,
      });
      stopInstanceSubscriptions = sandbox.stopInstanceSubscriptions;
      clearDynamicChildren = sandbox.clearDynamicChildren;
      applyActiveDynamicTheme = sandbox.applyDynamicTheme;

      childCleanup = options.childDemo.setup?.({
        host: contentHost,
        refs: sandbox.childRefs,
        api: sandbox.childApi,
      });
      stampProjectionSurfaces();
      stopObservingMarkerChanges = observeProjectionSurfaceMarkers(
        document,
        ownerMarker,
        generationMarker,
        stampProjectionSurfaces
      );
      applyLocked(context);
    } catch (error) {
      const failures: unknown[] = [error];
      const attempt = (operation: () => void) => {
        try {
          operation();
        } catch (failure) {
          failures.push(failure);
        }
      };
      attempt(stopInstanceSubscriptions);
      attempt(clearDynamicChildren);
      attempt(stopObservingMarkerChanges);
      attempt(clearPreservedThemes);
      for (const cleanup of appearanceCleanups) attempt(cleanup);
      for (const { element, listener } of listeners) {
        attempt(() => element.removeEventListener('valueChange', listener));
      }
      if (typeof childCleanup === 'function') attempt(childCleanup);
      if (stampActiveProjectionSurfaces === stampProjectionSurfaces)
        stampActiveProjectionSurfaces = null;
      activeContext = null;
      applyActiveDynamicTheme = null;
      if (failures.length > 1)
        throw new AggregateError(failures, 'Projection setup and cleanup failed', { cause: error });
      throw error;
    }

    let cleaned = false;
    return () => {
      if (cleaned) return;
      cleaned = true;
      eventGateOpen = false;
      let cleanupFailed = false;
      let cleanupFailure: unknown;
      const attempt = (operation: () => void): void => {
        try {
          operation();
        } catch (error) {
          if (!cleanupFailed) {
            cleanupFailed = true;
            cleanupFailure = error;
          }
        }
      };

      attempt(stopInstanceSubscriptions);
      attempt(clearDynamicChildren);
      attempt(stopObservingMarkerChanges);
      attempt(clearPreservedThemes);
      for (const cleanup of appearanceCleanups) attempt(cleanup);
      for (const id of controlIds) {
        if (id === 'runtime' && runtimeTabs) continue;
        attempt(() =>
          context.api.call(CONTROL_REFS[id].root, 'close', 'projection composition cleanup')
        );
      }
      for (const { element, listener } of listeners) {
        attempt(() => element.removeEventListener('valueChange', listener));
      }
      if (typeof childCleanup === 'function') attempt(childCleanup);
      if (activeContext === context) {
        activeContext = null;
        applyActiveDynamicTheme = null;
        if (stampActiveProjectionSurfaces === stampProjectionSurfaces) {
          stampActiveProjectionSurfaces = null;
        }
      }

      if (cleanupFailed) throw cleanupFailure;
    };
  };

  const contentNode: DemoBoxNode = {
    kind: 'box',
    ref: CONTENT_REF,
    className: 'pui-projection-content',
    attrs: {
      ...coordinateAttrs,
      'data-projection-content': '',
      'data-projection-id': options.contentRecipe?.id ?? options.componentId,
      ...(componentRootPrototypeId
        ? { 'data-projection-prototype': componentRootPrototypeId }
        : {}),
    },
    children: [projectedChild],
  };

  const demo: DemoSpec = {
    type: 'demo',
    setup,
    root: {
      kind: 'box',
      ref: SCOPE_REF,
      className: 'pui-projection-scope',
      attrs: {
        'data-projection-scope': options.ownerId,
        ...(options.scopeInlineStyle ? { style: options.scopeInlineStyle } : {}),
        'data-projection-family': options.projectionFamilyId,
        'data-projection-runtime': options.runtimeId,
        'data-projection-generation': String(options.generation),
        'data-projection-state': 'preparing',
        'aria-busy': 'true',
      },
      children: runtimeTabs
        ? [
            createProjectedProto(tabsParts.root, coordinateAttrs, rendererThemeSurfaceStyle, {
              ref: CONTROL_REFS.runtime.root,
              props: {
                value: options.runtimeId,
                orientation: 'horizontal',
                activationMode: 'manual',
                ...(options.projectionFamilyId === 'shadcn'
                  ? { styleProfile: options.controls.runtime.shadcnStyleProfile ?? 'rhea' }
                  : {}),
              },
              surfaceStyle: { width: '100%', minWidth: '0', gap: '1rem' },
              children: [
                {
                  kind: 'box',
                  className: 'pui-projection-controls pui-runtime-tabs-controls',
                  attrs: coordinateAttrs,
                  children: controls,
                },
                ...options.controls.runtime.options.map((option) =>
                  createProjectedProto(tabsParts.content, coordinateAttrs, undefined, {
                    props: { value: option.value, keepMounted: true },
                    children: option.value === options.runtimeId ? [contentNode] : [],
                  })
                ),
              ],
            }),
          ]
        : [
            {
              kind: 'box',
              className: 'pui-projection-controls',
              attrs: coordinateAttrs,
              children: controls,
            },
            contentNode,
          ],
    },
  };
  assertDemoSpec(demo);

  return {
    demo,
    setLocked(nextLocked) {
      if (nextLocked) controlAcceptanceEpoch++;
      locked = nextLocked;
      if (activeContext) applyLocked(activeContext);
    },
    setEventGateOpen(open) {
      if (!open) controlAcceptanceEpoch++;
      eventGateOpen = open;
    },
    setThemeSurfaceStyle(nextThemeSurfaceStyle) {
      const nextTheme = copyThemeSurfaceStyle(nextThemeSurfaceStyle, themeSurfaceStyle);
      updateRendererThemeSurfaceStyles(demo.root, nextTheme);
      themeSurfaceStyle = nextTheme;
      applyActiveDynamicTheme?.();
      stampActiveProjectionSurfaces?.();
      if (activeContext?.api.setSurfaceStyle)
        pushNestedOwnedThemeSurfaces(demo.root, activeContext.api, nextTheme);
    },
    restoreFocus(focusKey) {
      if (!activeContext) return false;
      const controlId = (Object.keys(PROJECTION_FOCUS_KEYS) as ProjectionControlId[]).find(
        (id) => PROJECTION_FOCUS_KEYS[id] === focusKey
      );
      if (!controlId) return false;
      const triggerRef = CONTROL_REFS[controlId].trigger;
      const trigger = activeContext.refs[triggerRef];
      if (!trigger) return false;
      activeContext.api.call(triggerRef, 'focusSelf', { reason: 'programmatic' });
      return true;
    },
  };
}
