import type { Prototype } from '@proto.ui/core';
import type { TextRootExposes } from '@proto.ui/prototypes-base/text';
import textRootProto from './root.proto';
import type { ShadcnTextRootProps } from './root.proto';

const textRoot: Prototype<ShadcnTextRootProps, TextRootExposes> = textRootProto as Prototype<
  ShadcnTextRootProps,
  TextRootExposes
>;

export default textRoot;
export { textRoot, textRoot as shadcnTextRoot, textRoot as ShadcnTextRoot };
export type {
  TextRootProps,
  TextRootExposes,
  TextRootExposes as ShadcnTextRootExposes,
} from '@proto.ui/prototypes-base/text';
export type { ShadcnTextRootProps } from './root.proto';
export { SHADCN_TYPOGRAPHY } from './typography';
