import {
  createInstanceTreeMarkers,
  releaseWebTriggerSurface,
  type LogicalInstanceToken,
  type NativeFocusReadiness,
} from '@proto.ui/adapter-base';

const markers = createInstanceTreeMarkers('@proto.ui/adapter-react/__proto_instance', {
  releaseTriggerSurface: releaseWebTriggerSurface,
});

export const {
  PROTO_INSTANCE: __REACT_PROTO_INSTANCE,
  createLogicalInstance,
  bindLogicalParent,
  markProtoInstance,
  unbindProtoInstance,
  setProtoParent,
  clearProtoParentProjection,
  getProtoParent,
  getPrototypeByInstance,
  getLogicalParent,
  getLogicalRoot,
  getLogicalPrototype,
  mergeLogicalTriggerGroup,
  getLogicalTriggerGroupAnchor,
  setLogicalEventRouteOwner,
  getLogicalEventRouteOwner,
  getLogicalEventRouteSurfaceForTarget,
  resolveLogicalTriggerEventRouteForTarget,
  isLogicalEventRouteCandidate,
  getLogicalTriggerSurfaceOwner,
  getLogicalTriggerSurfaceRoot,
  subscribeLogicalTriggerSurface,
  getLogicalEventTarget,
  bindLogicalEventTarget,
  unbindLogicalEventTarget,
  isNativeFocusTargetReady,
  isFocusTargetOwnerReady,
  subscribeFocusTargetOwnerReady,
  subscribeFocusSurfaceReady,
} = markers;

export function registerNativeFocusReadiness(
  instance: LogicalInstanceToken,
  source: NativeFocusReadiness,
  options?: { deferPublication?: boolean }
): (() => void) & { publish(): void } {
  return markers.registerNativeFocusReadiness(instance, source, options);
}
