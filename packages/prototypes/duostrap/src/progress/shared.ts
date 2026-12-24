import type { ProgressPartProps, ProgressRootProps } from '@proto.ui/prototypes-base/progress';
import {
  DUOSTRAP_PROGRESS_CONTEXT,
  DUOSTRAP_PROGRESS_VARIANTS,
  type DuostrapProgressContext,
  type DuostrapProgressVariant,
} from './context';

export {
  DUOSTRAP_PROGRESS_CONTEXT,
  DUOSTRAP_PROGRESS_VARIANTS,
  type DuostrapProgressContext,
  type DuostrapProgressVariant,
};

export type DuostrapProgressVariantChoice = DuostrapProgressVariant | 'inherit';
export type DuostrapProgressDirection = 'ltr' | 'rtl';

export type DuostrapProgressRootProps = ProgressRootProps & {
  variant?: DuostrapProgressVariant;
  dir?: DuostrapProgressDirection;
};

export type DuostrapProgressPartProps = ProgressPartProps & {
  variant?: DuostrapProgressVariantChoice;
};

export function normalizeDuostrapProgressVariant(value: unknown): DuostrapProgressVariant | null {
  if (value === undefined || value === null || value === 'inherit') return null;
  if (DUOSTRAP_PROGRESS_VARIANTS.includes(value as DuostrapProgressVariant)) {
    return value as DuostrapProgressVariant;
  }
  return null;
}
