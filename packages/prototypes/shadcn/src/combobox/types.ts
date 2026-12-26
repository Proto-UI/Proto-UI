import type * as Base from '@proto.ui/prototypes-base/combobox';
import type { ShadcnStyleProps } from '../style-scope';
export type ComboboxRootProps = Base.ComboboxRootProps & ShadcnStyleProps;
export type ComboboxInputProps = Base.ComboboxInputProps &
  ShadcnStyleProps & {
    invalid?: boolean;
  };
export type ComboboxTriggerProps = Base.ComboboxTriggerProps & ShadcnStyleProps;
export type ComboboxChipsProps = Base.ComboboxChipsProps & ShadcnStyleProps;
export type ComboboxChipRemoveProps = Base.ComboboxChipRemoveProps & ShadcnStyleProps;
export type ComboboxContentProps = Base.ComboboxContentProps & ShadcnStyleProps;
export type ComboboxItemProps = Base.ComboboxItemProps & ShadcnStyleProps;
export type ComboboxEmptyProps = Base.ComboboxEmptyProps & ShadcnStyleProps;
export type {
  ComboboxRootExposes,
  ComboboxInputExposes,
  ComboboxTriggerExposes,
  ComboboxChipsExposes,
  ComboboxChipRemoveExposes,
  ComboboxContentExposes,
  ComboboxItemExposes,
  ComboboxEmptyExposes,
} from '@proto.ui/prototypes-base/combobox';
