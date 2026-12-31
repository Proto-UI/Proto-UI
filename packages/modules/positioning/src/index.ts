export { PositioningModuleDef } from './create';
export { readAvailableLayout } from './available-layout';
export { ANCHORED_POSITION_HOST_CAP } from './caps';
export type { AnchoredPositionHost, AnchoredPositionHostLease } from './caps';
export type { PositioningFacade, PositioningModule, PositioningPort } from './types';
export type {
  GeometryAuthoringHandle,
  GeometryAuthoringMode,
  GeometryAuthoringOptions,
  GeometryAuthoringRequest,
} from './geometry-authoring';
export { createFloatingUiAnchoredPositionHost } from './web/floating-ui-host';

export { AVAILABLE_SPACE_HOST_CAP } from './caps';
export type {
  AvailableSpaceHost,
  AvailableSpaceHostLease,
  AvailableSpaceHostConnection,
} from './caps';
export { createWebAvailableSpaceHost } from './web/available-space-host';

export { CONTEXT_MENU_INPUT_HOST_CAP, CONTEXT_MENU_INPUT_RUN_IN_CALLBACK_CAP } from './caps';
export type {
  ContextMenuInputHost,
  ContextMenuInputHostBinding,
  ContextMenuInputHostLease,
} from './caps';
export { createWebContextMenuInputHost } from './web/context-menu-input-host';

export { readWebLayoutGap, readWebLayoutProgress } from './web/available-layout-host';
export { acquireWebTranslation } from './web/translation-composition';
