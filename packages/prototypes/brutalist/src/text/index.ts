import type { Prototype } from '@proto.ui/core';
import type { TextRootExposes, TextRootProps } from '@proto.ui/prototypes-base/text';
import textProto from './root.proto';

const textRoot: Prototype<TextRootProps, TextRootExposes> = textProto as Prototype<
  TextRootProps,
  TextRootExposes
>;

export { textRoot, textRoot as brutalistTextRoot, textRoot as BrutalistTextRoot };
export default textRoot;
export type {
  TextRootProps,
  TextRootExposes,
  TextRootProps as BrutalistTextRootProps,
  TextRootExposes as BrutalistTextRootExposes,
} from '@proto.ui/prototypes-base/text';
