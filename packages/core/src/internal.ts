export type * from './authoring-layer';
export { readAdapterWindowLeaf, type AdapterWindowLeaf } from './adapter-window-leaf.ts';
export type { AuthoringScroll } from './authoring-types';
export { bindUnboundAuthoring } from './internal/authoring-host.ts';
export {
  createFallbackPresenceOwner,
  createFeedbackPresenceOwner,
  createPresence,
  followPath,
  whenSettled,
  type PresencePhase,
  type PresenceScheduler,
} from './authoring-presence-runtime.ts';
export { createPresencePathEnds } from './authoring-presence-path.ts';
export * from './exposed-state-names.ts';
export * from './spec/feedback/root-effect.ts';
export { isPercentageRootTranslationV1 } from './spec/feedback/application-role.ts';

export {
  asHookTrace,
  bindAsHookRuntime,
  enterActiveAsHookContext,
  exitActiveAsHookContext,
  getActiveAsHookContext,
  getAsHookRuntime,
  tryGetActiveAsHookContext,
  type ActiveAsHookContext,
} from './internal/authoring-hook-context.ts';
export {
  enterActiveRuntimeDelayContext,
  exitActiveRuntimeDelayContext,
  getActiveRuntimeDelayContext,
  type ActiveRuntimeDelayContext,
  type RuntimeDelayTask,
} from './internal/runtime-delay-context.ts';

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
  AUTHORING_DATE_OPTIONS,
  AUTHORING_NUMBER_OPTIONS,
  AUTHORING_DEF_METHODS,
  AUTHORING_DEF_NAMESPACES,
  AUTHORING_HIT_PARTICIPATION_MODES,
  AUTHORING_MOTION_INPUTS,
  motionInputError,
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
export { windowRange as selectWindowRange } from './window-range.ts';
export { firstAvailableColumn, occupyGrid, type GridInterval } from './table-grid.ts';
export * from './table-structure.ts';
