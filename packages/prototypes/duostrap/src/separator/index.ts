import type { Prototype } from '@proto.ui/core';
import type { SeparatorRootExposes, SeparatorRootProps } from '@proto.ui/prototypes-base/separator';
import separatorProto from './root.proto';

export const separatorRoot: Prototype<SeparatorRootProps, SeparatorRootExposes> =
  separatorProto as Prototype<SeparatorRootProps, SeparatorRootExposes>;

export default separatorRoot;
export type { SeparatorRootProps, SeparatorRootExposes };
