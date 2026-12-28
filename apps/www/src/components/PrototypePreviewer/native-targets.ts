import type { RuntimeId } from './runtimes/ids';

export const nativeTargets = ['flutter', 'gpui'] as const;
export type NativeTarget = (typeof nativeTargets)[number];
export type PreviewTarget = RuntimeId | NativeTarget;
export const nativeNames = { flutter: 'Flutter', gpui: 'GPUI' };
export function isNativeTarget(value: string): value is NativeTarget {
  return nativeTargets.some((target) => target === value);
}
