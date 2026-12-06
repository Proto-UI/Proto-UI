import { createContextKey } from '@proto.ui/core';
import type { ProgressPartProps, ProgressRootProps } from '@proto.ui/prototypes-base/progress';

export const DUOSTRAP_PROGRESS_VARIANTS = [
  'default',
  'info',
  'success',
  'warning',
  'danger',
] as const;

export type DuostrapProgressVariant = (typeof DUOSTRAP_PROGRESS_VARIANTS)[number];
export type DuostrapProgressVariantChoice = DuostrapProgressVariant | 'inherit';
export type DuostrapProgressDirection = 'ltr' | 'rtl';

export type DuostrapProgressRootProps = ProgressRootProps & {
  variant?: DuostrapProgressVariant;
  dir?: DuostrapProgressDirection;
};

export type DuostrapProgressPartProps = ProgressPartProps & {
  variant?: DuostrapProgressVariantChoice;
};

export type DuostrapProgressContext = {
  variant: DuostrapProgressVariant;
};

export const DUOSTRAP_PROGRESS_CONTEXT =
  createContextKey<DuostrapProgressContext>('duostrap-progress');

export function normalizeDuostrapProgressVariant(value: unknown): DuostrapProgressVariant | null {
  if (value === undefined || value === null || value === 'inherit') return null;
  if (DUOSTRAP_PROGRESS_VARIANTS.includes(value as DuostrapProgressVariant)) {
    return value as DuostrapProgressVariant;
  }
  return null;
}
