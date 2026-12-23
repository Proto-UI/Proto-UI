import type { Prototype } from '@proto.ui/core';
import type { LabelRootExposes } from '@proto.ui/prototypes-base/label';
import labelRootProto from './root.proto';
import type { ShadcnLabelRootProps } from './root.proto';

const labelRoot: Prototype<ShadcnLabelRootProps, LabelRootExposes> = labelRootProto as Prototype<
  ShadcnLabelRootProps,
  LabelRootExposes
>;

export default labelRoot;
export { labelRoot };
export type { ShadcnLabelRootProps } from './root.proto';
export type { LabelRootProps, LabelRootExposes } from '@proto.ui/prototypes-base/label';
