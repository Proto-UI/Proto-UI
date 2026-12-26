import type { Prototype } from '@proto.ui/core';
import type { InputRootExposes, InputRootProps } from '@proto.ui/prototypes-base/input';
import root from './root.proto';

export type LiquidGlassInputRootProps = InputRootProps & { material?: 'auto' | 'opaque' };

export const inputRoot: Prototype<LiquidGlassInputRootProps, InputRootExposes> =
  root as unknown as Prototype<LiquidGlassInputRootProps, InputRootExposes>;
export const liquidGlassInputRoot = inputRoot;
export default inputRoot;
export type * from '@proto.ui/prototypes-base/input';
