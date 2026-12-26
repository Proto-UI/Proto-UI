import type { FormActionProps } from '@proto.ui/prototypes-base/form';
import type { ContentActionVariant } from '../content-action';

export type LiquidGlassFormActionVariant = ContentActionVariant;

export interface LiquidGlassFormActionProps extends FormActionProps {
  material?: 'auto' | 'opaque';
  variant?: LiquidGlassFormActionVariant;
}
