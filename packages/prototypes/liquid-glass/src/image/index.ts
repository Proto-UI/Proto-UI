import type { Prototype } from '@proto.ui/core';
import type {
  ImageRootExposes,
  ImageRootProps,
  ImageRootStateHandles,
} from '@proto.ui/prototypes-base/image';
import imageProto, { type LiquidGlassImageRadius } from './root.proto';

export interface LiquidGlassImageRootProps extends ImageRootProps {
  /** Optional concentric corner framing inside rounded content containers. */
  radius?: LiquidGlassImageRadius;
}

export const imageRoot: Prototype<LiquidGlassImageRootProps, ImageRootExposes> =
  imageProto as Prototype<LiquidGlassImageRootProps, ImageRootExposes>;

export { imageRoot as liquidGlassImageRoot };
export default imageRoot;
export type { LiquidGlassImageRadius, ImageRootProps, ImageRootExposes, ImageRootStateHandles };
