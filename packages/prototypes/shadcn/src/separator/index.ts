import type { Prototype } from '@proto.ui/core';
import separatorRootProto from './root.proto';
import type {
  ShadcnSeparatorRootAsHookContract,
  ShadcnSeparatorRootExposes,
  ShadcnSeparatorRootProps,
  ShadcnSeparatorRootStateHandles,
} from './types';

const separatorRoot: Prototype<ShadcnSeparatorRootProps, ShadcnSeparatorRootExposes> =
  separatorRootProto as unknown as Prototype<
    ShadcnSeparatorRootProps,
    ShadcnSeparatorRootExposes
  >;

export { separatorRoot as default, separatorRoot as shadcnSeparatorRoot };
export type {
  ShadcnSeparatorRootProps,
  ShadcnSeparatorRootExposes,
  ShadcnSeparatorRootStateHandles,
  ShadcnSeparatorRootAsHookContract,
};
