import type { AsHookCaller, Prototype } from '@proto.ui/core';
import imageRootProto, {
  asImageRoot as asImageRootProto,
  type ImageRootHookResult,
} from './root.proto';
import type { ImageRootExposes, ImageRootProps, ImageRootStateHandles } from './types';

export const asImageRoot: AsHookCaller<ImageRootProps, ImageRootExposes, {}> =
  asImageRootProto as unknown as AsHookCaller<ImageRootProps, ImageRootExposes, {}>;

export const imageRoot: Prototype<ImageRootProps, ImageRootExposes> = imageRootProto as Prototype<
  ImageRootProps,
  ImageRootExposes
>;

export default imageRoot;
export type { ImageRootProps, ImageRootExposes, ImageRootStateHandles, ImageRootHookResult };
