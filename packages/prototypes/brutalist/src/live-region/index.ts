import type { Prototype } from '@proto.ui/core';
import liveRegionProto from './root.proto';
import type { BrutalistLiveRegionRootExposes, BrutalistLiveRegionRootProps } from './types';

const liveRegionRoot: Prototype<BrutalistLiveRegionRootProps, BrutalistLiveRegionRootExposes> =
  liveRegionProto as Prototype<BrutalistLiveRegionRootProps, BrutalistLiveRegionRootExposes>;

export {
  liveRegionRoot,
  liveRegionRoot as brutalistLiveRegionRoot,
  liveRegionRoot as BrutalistLiveRegionRoot,
};
export type {
  LiveRegionPoliteness,
  BrutalistLiveRegionRootProps,
  BrutalistLiveRegionRootExposes,
  BrutalistLiveRegionRootStateHandles,
  BrutalistLiveRegionRootAsHookContract,
} from './types';
