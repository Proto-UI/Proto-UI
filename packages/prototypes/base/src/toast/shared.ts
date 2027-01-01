export {
  TOAST_CONTEXT,
  TOAST_DEFAULT_GAP,
  TOAST_FAMILY,
  TOAST_VIEWPORT_CONTEXT,
  type ToastViewportContextValue,
} from './authoring';

export const TOAST_POSITIONS = [
  'top-left',
  'top-center',
  'top-right',
  'bottom-left',
  'bottom-center',
  'bottom-right',
] as const;

export const TOAST_TYPES = ['default', 'success', 'info', 'warning', 'error', 'loading'] as const;

export const TOAST_SWIPE_DIRECTIONS = ['right', 'left', 'up', 'down', 'none'] as const;
