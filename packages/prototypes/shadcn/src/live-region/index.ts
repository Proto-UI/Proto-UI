import type { Prototype } from '@proto.ui/core';
import type {
  LiveRegionRootExposes,
  LiveRegionRootProps,
} from '@proto.ui/prototypes-base/live-region';
import liveRegionRootProto from './root.proto';

export const liveRegionRoot: Prototype<LiveRegionRootProps, LiveRegionRootExposes> =
  liveRegionRootProto as Prototype<LiveRegionRootProps, LiveRegionRootExposes>;

export default liveRegionRoot;
export { liveRegionRoot as shadcnLiveRegionRoot };
export type {
  LiveRegionPoliteness,
  LiveRegionRootProps,
  LiveRegionRootExposes,
  LiveRegionRootStateHandles,
  LiveRegionRootAsHookContract,
  LiveRegionRootProps as ShadcnLiveRegionRootProps,
  LiveRegionRootExposes as ShadcnLiveRegionRootExposes,
} from '@proto.ui/prototypes-base/live-region';
