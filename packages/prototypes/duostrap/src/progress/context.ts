import { createContextKey } from '@proto.ui/core/authoring';

export const DUOSTRAP_PROGRESS_VARIANTS = [
  'default',
  'info',
  'success',
  'warning',
  'danger',
] as const;

export type DuostrapProgressVariant = (typeof DUOSTRAP_PROGRESS_VARIANTS)[number];

export type DuostrapProgressContext = {
  variant: DuostrapProgressVariant;
};

export const DUOSTRAP_PROGRESS_CONTEXT =
  createContextKey<DuostrapProgressContext>('duostrap-progress');
