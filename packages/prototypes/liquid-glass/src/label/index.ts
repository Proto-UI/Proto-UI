import type { Prototype } from '@proto.ui/core';
import type { LabelRootExposes, LabelRootProps } from '@proto.ui/prototypes-base/label';
import labelProto, { type LiquidGlassLabelTone } from './root.proto';

export type LiquidGlassLabelRootProps = LabelRootProps & {
  /** Content-layer label ink hierarchy over translucent Liquid Glass scenes. */
  tone?: LiquidGlassLabelTone;
};

const labelRoot: Prototype<LiquidGlassLabelRootProps, LabelRootExposes> = labelProto as Prototype<
  LiquidGlassLabelRootProps,
  LabelRootExposes
>;

export { labelRoot };
export default labelRoot;
export type { LiquidGlassLabelTone };
export type { LabelRootProps, LabelRootExposes } from '@proto.ui/prototypes-base/label';
