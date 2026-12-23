import type { Prototype } from '@proto.ui/core';
import type { SeparatorRootExposes, SeparatorRootProps } from '@proto.ui/prototypes-base/separator';
import separatorProto from './root.proto';

export interface LiquidGlassSeparatorRootProps extends SeparatorRootProps {
  /** 'auto' renders a vibrant translucent hairline; 'opaque' forces a solid separator stroke. */
  material?: 'auto' | 'opaque';
}

const separatorRoot: Prototype<LiquidGlassSeparatorRootProps, SeparatorRootExposes> =
  separatorProto as Prototype<LiquidGlassSeparatorRootProps, SeparatorRootExposes>;

export { separatorRoot, separatorRoot as liquidGlassSeparatorRoot };
export default separatorRoot;
export type * from '@proto.ui/prototypes-base/separator';
