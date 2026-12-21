import type { Prototype } from '@proto.ui/core';
import surfaceRootProto, { asSurfaceRoot, type SurfaceRootHookResult } from './root.proto';
import type { SurfaceRootExposes, SurfaceRootProps } from './types';

const surfaceRoot: Prototype<SurfaceRootProps, SurfaceRootExposes> = surfaceRootProto as Prototype<
  SurfaceRootProps,
  SurfaceRootExposes
>;

export { asSurfaceRoot, surfaceRoot };
export default surfaceRoot;
export type { SurfaceRootHookResult };
export type { SurfaceRootProps, SurfaceRootExposes, SurfaceRootAsHookContract } from './types';
