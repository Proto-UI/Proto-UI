import type { RuntimeId } from './runtimes/ids';

export const nativeTargets = ['flutter', 'gpui'] as const;
export type NativeTarget = (typeof nativeTargets)[number];
export type PreviewTarget = RuntimeId | NativeTarget;
export const nativeNames = { flutter: 'Flutter', gpui: 'GPUI' };
export function isNativeTarget(value: string): value is NativeTarget {
  return nativeTargets.some((target) => target === value);
}

/** What an engine can show of a demo: `true`, or the reason why it cannot show it. */
export type NativeState = true | string;

/** The id of the demo that a native engine shows. */
export type NativeComponent = string;
export function isNativeComponent(value: unknown): value is NativeComponent {
  return typeof value === 'string' && value !== '';
}
