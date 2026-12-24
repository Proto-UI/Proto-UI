import { createContextKey, type RunHandle } from '@proto.ui/core';
import { TOAST_FAMILY } from './authoring';
import type { ToastPosition, ToastSwipeDirection, ToastType } from './types';

export { TOAST_FAMILY };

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

export const TOAST_STACK_TIERS = ['front', 'second', 'third', 'back', 'overflow'] as const;

export type ToastViewportContextValue = {
  position: ToastPosition;
  expanded: boolean;
  paused: boolean;
  visibleToasts: number;
  duration: number | null;
  swipeDirection: ToastSwipeDirection;
  dismissEpoch: number;
  dismissReason: string;
  openIds: string[];
};

export const TOAST_VIEWPORT_CONTEXT =
  createContextKey<ToastViewportContextValue>('base-toast-viewport');

export const TOAST_CONTEXT = createContextKey<{
  id: string;
  open: boolean;
  type: ToastType;
  dismissible: boolean;
}>('base-toast');

let nextId = 0;
export const createToastId = () => `pui-toast-${++nextId}`;

export function dismissToast(run: RunHandle<any>, reason: string) {
  try {
    const fn = run.anatomy.partsOf(TOAST_FAMILY, 'root')[0]?.getExpose('close');
    if (typeof fn === 'function') fn(reason);
  } catch (error) {
    const code = (error as { code?: string })?.code;
    if (code === 'ANATOMY_CLAIM_INVALID' || code === 'CONTEXT_DISCONNECTED') return;
    throw error;
  }
}
