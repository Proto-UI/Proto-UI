import type { Prototype } from '@proto.ui/core';
import type {
  InputRootExposes,
  InputRootProps as BaseInputRootProps,
} from '@proto.ui/prototypes-base/input';
import root from './root.proto';

export type LiquidGlassInputRootProps = BaseInputRootProps & {
  /** Auto enhances the editing surface as static liquid glass; pass opaque to opt out. */
  material?: 'auto' | 'opaque';
};

export const inputRoot: Prototype<LiquidGlassInputRootProps, InputRootExposes> =
  root as unknown as Prototype<LiquidGlassInputRootProps, InputRootExposes>;
export const liquidGlassInputRoot = inputRoot;
export default inputRoot;
export type * from '@proto.ui/prototypes-base/input';
