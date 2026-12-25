import type { RunHandle } from '@proto.ui/core';
import { SLIDER_FAMILY } from './authoring';

/** 0.3 bridge used by the Field Thumb to reach the Root's exposed actions. */
export function sliderMethod(run: RunHandle<any>, key: string, ...args: unknown[]) {
  const fn = run.anatomy.partsOf(SLIDER_FAMILY, 'root')[0]?.getExpose(key);
  return typeof fn === 'function' ? fn(...args) : false;
}
