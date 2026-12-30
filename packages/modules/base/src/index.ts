export * from './caps-vault';
export * from './module-base';
export * from './create-module';
export * from './system-caps';
export * from './json-value';

// 只有仍由 Root Motion 持有的等比按压缩放可与贴边布局组合。
export const webMotionScales = new WeakMap<object, string>();
/** The element that a positioned element stands at now, from the host that places it. */
export const webAnchors = new WeakMap<object, object>();
/** The px of its height that a motion hides of an element now. Whoever places it counts them too. */
export const webFolds = new WeakMap<object, number>();
