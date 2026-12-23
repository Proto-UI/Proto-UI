import type { Prototype } from '@proto.ui/core';
import root from './root.proto';
import type { InputRootExposes, InputRootProps } from '@proto.ui/prototypes-base/input';

export const inputRoot: Prototype<InputRootProps, InputRootExposes> = root as unknown as Prototype<
  InputRootProps,
  InputRootExposes
>;
export default inputRoot;
export type { InputRootProps, InputRootExposes } from '@proto.ui/prototypes-base/input';
