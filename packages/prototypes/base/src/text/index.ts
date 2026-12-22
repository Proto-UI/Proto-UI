import type { Prototype } from '@proto.ui/core';
import textRootProto, { asTextRoot, type TextRootHookResult } from './root.proto';
import type { TextRootExposes, TextRootProps } from './types';

const textRoot: Prototype<TextRootProps, TextRootExposes> = textRootProto as Prototype<
  TextRootProps,
  TextRootExposes
>;

export { asTextRoot, textRoot };
export default textRoot;
export type { TextRootHookResult };
export type { TextRootProps, TextRootExposes } from './types';
