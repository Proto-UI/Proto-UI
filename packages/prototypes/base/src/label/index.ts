import type { Prototype } from '@proto.ui/core';
import labelRootProto, { asLabelRoot, type LabelRootHookResult } from './root.proto';
import type { LabelRootExposes, LabelRootProps } from './types';

const labelRoot: Prototype<LabelRootProps, LabelRootExposes> = labelRootProto as Prototype<
  LabelRootProps,
  LabelRootExposes
>;

export { asLabelRoot, labelRoot };
export default labelRoot;
export type { LabelRootHookResult };
export type { LabelRootProps, LabelRootExposes } from './types';
