import type { Prototype } from '@proto.ui/core';
import liveRegionRootProto, { asLiveRegionRoot, type LiveRegionRootHookResult } from './root.proto';
import type { LiveRegionRootExposes, LiveRegionRootProps } from './types';

const liveRegionRoot: Prototype<LiveRegionRootProps, LiveRegionRootExposes> =
  liveRegionRootProto as Prototype<LiveRegionRootProps, LiveRegionRootExposes>;

export { asLiveRegionRoot, liveRegionRoot };
export default liveRegionRoot;
export type { LiveRegionRootHookResult };
export type {
  LiveRegionPoliteness,
  LiveRegionRootProps,
  LiveRegionRootExposes,
  LiveRegionRootStateHandles,
  LiveRegionRootAsHookContract,
} from './types';
