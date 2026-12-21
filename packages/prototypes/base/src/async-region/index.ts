import type { Prototype } from '@proto.ui/core';
import asyncRegionRootProto, {
  asAsyncRegionRoot,
  type AsyncRegionRootHookResult,
} from './root.proto';
import type { AsyncRegionRootExposes, AsyncRegionRootProps } from './types';

const asyncRegionRoot: Prototype<AsyncRegionRootProps, AsyncRegionRootExposes> =
  asyncRegionRootProto as Prototype<AsyncRegionRootProps, AsyncRegionRootExposes>;

export { asAsyncRegionRoot, asyncRegionRoot };
export default asyncRegionRoot;
export type { AsyncRegionRootHookResult };
export type {
  AsyncRegionRootProps,
  AsyncRegionRootExposes,
  AsyncRegionRootStateHandles,
  AsyncRegionRootAsHookContract,
} from './types';
