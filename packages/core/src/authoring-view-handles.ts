import type {
  ScrollSurfaceHandle,
  ScrollSurfaceRequest,
  ScrollSurfaceRequestOutcome,
} from './scroll.ts';
import type { AccessibleHandle } from './a11y.ts';
import type { ReadHandle, ScrollViewHandle } from './authoring-types.ts';

export function createScrollViewHandle(
  surface: ScrollSurfaceHandle | undefined,
  mode?: 'horizontal' | 'vertical'
): ScrollViewHandle {
  if (surface && mode) surface.configure({ axes: mode });
  return Object.freeze({
    request(request: ScrollSurfaceRequest): ScrollSurfaceRequestOutcome {
      if (!surface) return { kind: 'rejected', reason: 'unavailable' };
      return surface.request(request);
    },
  });
}

export function createAccessibleId(
  a11y: AccessibleHandle | undefined,
  ensureSetup: (op: string) => void,
  isOwned: (value: unknown) => boolean,
  bridge: (value: string | ReadHandle<string>, prefix: string) => unknown,
  canBridge: boolean
): (value: string | ReadHandle<string>) => void {
  return (value) => {
    ensureSetup('asAccessible.id');
    if (typeof value === 'string') {
      a11y?.id(value);
      return;
    }
    if (!isOwned(value))
      throw new TypeError('[Authoring] asAccessible().id requires a string or owned read handle');
    if (a11y && canBridge) a11y.id(bridge(value, 'id') as never);
  };
}
