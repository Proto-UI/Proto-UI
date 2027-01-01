import type { TreeToggleProps } from '@proto.ui/prototypes-base/tree';

export type BrutalistTreeToggleSize = 'default' | 'icon';
export interface BrutalistTreeToggleProps extends TreeToggleProps {
  size?: BrutalistTreeToggleSize;
}
