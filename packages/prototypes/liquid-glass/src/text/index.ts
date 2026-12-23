import type { Prototype } from '@proto.ui/core';
import type { TextRootExposes, TextRootProps } from '@proto.ui/prototypes-base/text';
import textRootProto from './root.proto';

const textRoot: Prototype<TextRootProps, TextRootExposes> = textRootProto as Prototype<
  TextRootProps,
  TextRootExposes
>;

export default textRoot;
export { textRoot, textRoot as liquidGlassTextRoot, textRoot as LiquidGlassTextRoot };
export type {
  TextRootProps,
  TextRootExposes,
  TextRootProps as LiquidGlassTextRootProps,
  TextRootExposes as LiquidGlassTextRootExposes,
} from '@proto.ui/prototypes-base/text';
