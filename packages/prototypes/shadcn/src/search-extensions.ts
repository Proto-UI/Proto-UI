import type {
  ComboboxGroupProps as SearchGroupProps,
  ComboboxLabelProps as SearchLabelProps,
  ComboboxSeparatorProps as SearchSeparatorProps,
} from '@proto.ui/prototypes-base/combobox';
import { type ShadcnStyleProps } from './style-scope';

export type ShadcnSearchGroupProps = SearchGroupProps & ShadcnStyleProps;
export type ShadcnSearchLabelProps = SearchLabelProps & ShadcnStyleProps;
export type ShadcnSearchSeparatorProps = SearchSeparatorProps & ShadcnStyleProps;
