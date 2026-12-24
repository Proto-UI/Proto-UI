import type { FormActionProps } from '@proto.ui/prototypes-base/form';
import type { ContentActionVariant } from '../content-action';

export type LiquidGlassFormActionVariant = ContentActionVariant;
export const FORM_ACTION_VARIANTS = ['regular', 'prominent', 'destructive'] as const;

export interface LiquidGlassFormActionProps extends FormActionProps {
  variant?: LiquidGlassFormActionVariant;
}
