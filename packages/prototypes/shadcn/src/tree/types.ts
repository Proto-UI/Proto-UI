import type {
  TreeGroupProps as BaseTreeGroupProps,
  TreeItemProps as BaseTreeItemProps,
  TreeRootProps as BaseTreeRootProps,
  TreeToggleProps as BaseTreeToggleProps,
} from '@proto.ui/prototypes-base/tree';
import type { ShadcnStyleProps } from '../style-scope/context';

export type ShadcnTreeAppearance = 'default' | 'embedded';
export type ShadcnTreeItemAppearance = 'inherit' | ShadcnTreeAppearance;
export type ShadcnTreeToggleSize = 'default' | 'icon';
export interface ShadcnTreeRootProps extends BaseTreeRootProps, ShadcnStyleProps {
  appearance?: ShadcnTreeAppearance;
}
export interface ShadcnTreeItemProps extends BaseTreeItemProps, ShadcnStyleProps {
  appearance?: ShadcnTreeItemAppearance;
}
export type ShadcnTreeGroupProps = BaseTreeGroupProps;
export interface ShadcnTreeToggleProps extends BaseTreeToggleProps, ShadcnStyleProps {
  size?: ShadcnTreeToggleSize;
}
