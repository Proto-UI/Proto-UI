import type { Prototype } from '@proto.ui/core';
import type { TextRootExposes, TextRootProps } from '@proto.ui/prototypes-base/text';
import textRootProto from './root.proto';

const textRoot: Prototype<TextRootProps, TextRootExposes> = textRootProto as Prototype<
  TextRootProps,
  TextRootExposes
>;

export default textRoot;
export { textRoot, textRoot as duostrapTextRoot, textRoot as DuostrapTextRoot };
export type {
  TextRootProps,
  TextRootExposes,
  TextRootProps as DuostrapTextRootProps,
  TextRootExposes as DuostrapTextRootExposes,
} from '@proto.ui/prototypes-base/text';
