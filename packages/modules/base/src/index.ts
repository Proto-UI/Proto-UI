export * from './caps-vault';
export * from './module-base';
export * from './create-module';
export * from './system-caps';
export * from './json-value';

// 只有仍由 Root Motion 持有的等比按压缩放可与贴边布局组合。
export const webMotionScales = new WeakMap<object, string>();
/** What the root motion adds to the layout of an element: its size as a factor, its place in px. */
export const webMotionBoxes = new WeakMap<
  object,
  Readonly<{ across: number; down: number; x: number; y: number }>
>();
/** What a hand that catches an edge panel has to know, from the host that places the panel. */
export type WebEdgeLayout = Readonly<{
  /** The share of the panel that is drawn while its layout settles. */
  progress(): number | undefined;
  /** The px between the panel and its edge, which belong to its extent. */
  gap(): number;
}>;
export const webEdgeLayouts = new WeakMap<object, WebEdgeLayout>();
/** The element that a positioned element stands at now, from the host that places it. */
export const webAnchors = new WeakMap<object, object>();
/** The px of its height that a motion hides of an element now. Whoever places it counts them too. */
export const webFolds = new WeakMap<object, number>();
