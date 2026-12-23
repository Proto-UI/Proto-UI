import type { Prototype } from '@proto.ui/core';
import type {
  ImageRootExposes,
  ImageRootProps,
  ImageRootStateHandles,
} from '@proto.ui/prototypes-base/image';
import type { ShadcnStyleProps } from '../style-scope';
import imageProto, { type ShadcnImageRadius } from './root.proto';

export interface ShadcnImageRootProps extends ImageRootProps, ShadcnStyleProps {
  /** Optional corner framing; `'default'` follows the active Shadcn style profile. */
  radius?: ShadcnImageRadius;
}

export const imageRoot: Prototype<ShadcnImageRootProps, ImageRootExposes> = imageProto as Prototype<
  ShadcnImageRootProps,
  ImageRootExposes
>;

export { imageRoot as shadcnImageRoot };
export default imageRoot;
export type {
  ShadcnImageRadius,
  ImageRootProps,
  ImageRootExposes,
  ImageRootStateHandles,
  ImageRootExposes as ShadcnImageRootExposes,
};
