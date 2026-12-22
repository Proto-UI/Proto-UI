import type { Prototype } from '@proto.ui/core';
import type { LabelRootExposes, LabelRootProps } from '@proto.ui/prototypes-base/label';
import labelProto from './root.proto';

const labelRoot: Prototype<LabelRootProps, LabelRootExposes> = labelProto as Prototype<
  LabelRootProps,
  LabelRootExposes
>;

export { labelRoot };
export default labelRoot;
export type { LabelRootProps, LabelRootExposes } from '@proto.ui/prototypes-base/label';
