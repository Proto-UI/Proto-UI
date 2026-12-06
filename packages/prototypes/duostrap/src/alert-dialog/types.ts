import type {
  AlertDialogActionProps as BaseActionProps,
  AlertDialogContentProps as BaseContentProps,
  AlertDialogTriggerProps as BaseTriggerProps,
} from '@proto.ui/prototypes-base/alert-dialog';

export type DuostrapAlertDialogButtonVariant =
  | 'default'
  | 'primary'
  | 'warning'
  | 'danger'
  | 'success'
  | 'info'
  | 'inverse';

export type DuostrapAlertDialogSize = 'default' | 'sm';

export type DuostrapAlertDialogContentProps = BaseContentProps & {
  size?: DuostrapAlertDialogSize;
};

export interface DuostrapAlertDialogTriggerProps extends BaseTriggerProps {
  variant?: DuostrapAlertDialogButtonVariant;
}

export interface DuostrapAlertDialogActionProps extends BaseActionProps {
  variant?: DuostrapAlertDialogButtonVariant;
}
