import type {
  ToggleGroupRootProps,
  ToggleGroupRootExposes,
  ToggleGroupItemProps,
  ToggleGroupItemExposes,
} from '@proto.ui/prototypes-base/toggle-group';

export type DuostrapToggleGroupVariant =
  | 'default'
  | 'primary'
  | 'warning'
  | 'danger'
  | 'success'
  | 'info'
  | 'inverse';

export type DuostrapToggleGroupSize = 'default' | 'large' | 'small' | 'mini';

export type DuostrapToggleGroupRootProps = ToggleGroupRootProps & {
  variant?: DuostrapToggleGroupVariant;
  size?: DuostrapToggleGroupSize;
};

export type DuostrapToggleGroupRootExposes = ToggleGroupRootExposes;

export type DuostrapToggleGroupItemProps = ToggleGroupItemProps & {
  variant?: DuostrapToggleGroupVariant;
  size?: DuostrapToggleGroupSize;
};

export type DuostrapToggleGroupItemExposes = ToggleGroupItemExposes;
