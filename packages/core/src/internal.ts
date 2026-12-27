export * from './authoring-rule-projection.ts';
import type { AsHookRuntime, AsHookTraceEntry } from './prototype';
import type { DefHandle } from './handles';

export type * from './authoring-layer';
export {
  ROOT_SURFACE_CONTENT_MODEL_TAGS,
  ROOT_SURFACE_CONTENT_MODELS,
  ROOT_SURFACE_DOM_LAYOUTS,
  ROOT_SURFACE_DOM_TARGETS,
  ROOT_SURFACE_LAYOUT_TOKENS,
  ROOT_SURFACE_NATIVE_LAYOUTS,
  ROOT_SURFACE_NATIVE_TARGETS,
  ROOT_SURFACE_NON_NEUTRAL_TAGS,
  ROOT_SURFACE_TARGETS,
  isNeutralRootSurfaceLayoutToken,
  isRootSurfaceDomTarget,
  normalizeRootSurfaceContract,
  rootSurfaceIssue,
  type RootSurfaceContentModel,
  type RootSurfaceContract,
  type RootSurfaceLayoutPolicy,
  type RootSurfaceLayoutToken,
  type RootSurfaceResolution,
  type RootSurfaceTarget,
} from './root-surface.ts';
export { bindUnboundAuthoring } from './internal/authoring-host.ts';
export * from './exposed-state-names.ts';
export * from './spec/feedback/root-effect.ts';
export { isPercentageRootTranslationV1 } from './spec/feedback/application-role.ts';

export type RuntimeDelayTask = {
  cancel(): void;
};

export type ActiveAsHookContext = Readonly<{
  def: DefHandle<any, any>;
  rt: AsHookRuntime;
  facades: Record<string, unknown>;
  ports: Record<string, unknown>;
  /** Runtime callback scope, used by async task continuations that publish outside host callbacks. */
  invokeInCallbackScope?(fn: () => void): void;
}>;

export type ActiveRuntimeDelayContext = Readonly<{
  prototypeName: string;
  scheduleDelay(durationMs: number, callback: () => void): RuntimeDelayTask;
}>;

const activeAsHookContexts: ActiveAsHookContext[] = [];
const activeRuntimeDelayContexts: ActiveRuntimeDelayContext[] = [];
const asHookRuntimeByDef = new WeakMap<object, AsHookRuntime>();
const asHookTraces = new WeakMap<object, AsHookTraceEntry[]>();

export function asHookTrace(proto: object): AsHookTraceEntry[] {
  let list = asHookTraces.get(proto);
  if (!list) {
    asHookTraces.set(proto, (list = []));
    if (!Object.hasOwn(proto, '__asHooks')) {
      try {
        Object.defineProperty(proto, '__asHooks', { get: () => Object.freeze(list!.slice()) });
      } catch {}
    }
  }
  return list;
}

export function enterActiveAsHookContext(ctx: ActiveAsHookContext): void {
  activeAsHookContexts.push(ctx);
}

export function exitActiveAsHookContext(): void {
  activeAsHookContexts.pop();
}

export function getActiveAsHookContext(name: string): ActiveAsHookContext {
  const ctx = activeAsHookContexts.at(-1);
  if (!ctx) {
    throw new Error(`[AsHook] no active setup context for ${name}.`);
  }
  return ctx;
}

export function tryGetActiveAsHookContext(): ActiveAsHookContext | undefined {
  return activeAsHookContexts.at(-1);
}

export function enterActiveRuntimeDelayContext(ctx: ActiveRuntimeDelayContext): void {
  activeRuntimeDelayContexts.push(ctx);
}

export function exitActiveRuntimeDelayContext(): void {
  activeRuntimeDelayContexts.pop();
}

export function getActiveRuntimeDelayContext(): ActiveRuntimeDelayContext | undefined {
  return activeRuntimeDelayContexts.at(-1);
}

export function bindAsHookRuntime(def: object, runtime: AsHookRuntime): void {
  asHookRuntimeByDef.set(def, runtime);
}

export function getAsHookRuntime(def: object): AsHookRuntime | undefined {
  return asHookRuntimeByDef.get(def);
}

export { runAllSteps } from './internal/synchronous-steps.ts';
export { taskOperators, type TaskExecution, type TaskYield } from './internal/task-operators.ts';
export {
  hasNumberListOnlyConstraints,
  NUMBER_CONSTRAINT_KEYS,
  NUMBER_LIST_CONSTRAINT_KEYS,
  NUMBER_LIST_ONLY_CONSTRAINT_KEYS,
  numberConstraintViolation,
  numberListConstraintViolation,
  validateNumberConstraintsSpec,
  validateNumberListConstraintsSpec,
  type NumberConstraints,
  type NumberListConstraints,
  type NumberListSortOrder,
} from './authoring-constraints.ts';
export {
  AUTHORING_ACCESSIBLE_ARIA,
  AUTHORING_ACCESSIBLE_ROLES,
  AUTHORING_ACCESSIBLE_STATE_KEYS,
  AUTHORING_ACCESSIBLE_STATE_SPECS,
  AUTHORING_DEF_METHODS,
  AUTHORING_DEF_NAMESPACES,
  AUTHORING_HIT_PARTICIPATION_MODES,
  AUTHORING_MOTION_INPUTS,
  motionInputError,
  AUTHORING_HOST_ONLY_INTERFACE_MEMBERS,
  AUTHORING_HOST_ONLY_TYPE_EXPORTS,
  AUTHORING_HOST_ONLY_VALUE_EXPORTS,
  AUTHORING_INTERFACE_MEMBERS,
  AUTHORING_NAMESPACE_MEMBERS,
  AUTHORING_PORTABLE_TYPE_EXPORTS,
  AUTHORING_PORTABLE_VALUE_EXPORTS,
  AUTHORING_PREFERENCE_KEYS,
  AUTHORING_PROP_EMPTY_MODES,
  AUTHORING_TRAIT_EXPORTS,
  type AuthoringAccessibleRole,
  type AuthoringAccessibleRoleValue,
  type AuthoringAccessibleStateKey,
  type AuthoringAccessibleStateSpec,
  type AuthoringHitParticipationMode,
  type AuthoringPreferenceKey,
  type AuthoringPropEmptyMode,
} from './authoring-contract.ts';
export {
  computeTableCellCoordinates,
  matchOrderedPrefix,
  stepOrderedIndex,
} from './authoring-capabilities.ts';
