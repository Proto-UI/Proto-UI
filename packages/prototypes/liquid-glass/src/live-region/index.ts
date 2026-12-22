import type { Prototype } from '@proto.ui/core';
import type {
  LiveRegionRootExposes,
  LiveRegionRootProps,
} from '@proto.ui/prototypes-base/live-region';
import liveRegionProto from './root.proto';

const liveRegionRoot: Prototype<LiveRegionRootProps, LiveRegionRootExposes> =
  liveRegionProto as Prototype<LiveRegionRootProps, LiveRegionRootExposes>;

export { liveRegionRoot, liveRegionRoot as liquidGlassLiveRegionRoot };
export default liveRegionRoot;
export type {
  LiveRegionPoliteness,
  LiveRegionRootProps,
  LiveRegionRootExposes,
  LiveRegionRootStateHandles,
  LiveRegionRootAsHookContract,
} from '@proto.ui/prototypes-base/live-region';
