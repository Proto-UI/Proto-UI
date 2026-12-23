import type { AsHookCaller, Prototype } from '@proto.ui/core';
import separatorRootProto, {
  asSeparatorRoot as asSeparatorRootProto,
  type SeparatorRootHookResult,
} from './root.proto';
import type {
  SeparatorOrientation,
  SeparatorRootAsHookContract,
  SeparatorRootExposes,
  SeparatorRootProps,
  SeparatorRootStateHandles,
} from './types';

export const asSeparatorRoot: AsHookCaller<
  SeparatorRootProps,
  SeparatorRootExposes,
  SeparatorRootAsHookContract
> = asSeparatorRootProto as unknown as AsHookCaller<
  SeparatorRootProps,
  SeparatorRootExposes,
  SeparatorRootAsHookContract
>;

const separatorRoot: Prototype<SeparatorRootProps, SeparatorRootExposes> =
  separatorRootProto as Prototype<SeparatorRootProps, SeparatorRootExposes>;

export { separatorRoot };
export default separatorRoot;
export type {
  SeparatorOrientation,
  SeparatorRootProps,
  SeparatorRootExposes,
  SeparatorRootStateHandles,
  SeparatorRootAsHookContract,
  SeparatorRootHookResult,
};
