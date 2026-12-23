import type { Prototype } from '@proto.ui/core';
import root from './root.proto';
import type { TextareaRootExposes, TextareaRootProps } from '@proto.ui/prototypes-base/textarea';

export const textareaRoot: Prototype<TextareaRootProps, TextareaRootExposes> =
  root as unknown as Prototype<TextareaRootProps, TextareaRootExposes>;
export default textareaRoot;
export type { TextareaRootProps, TextareaRootExposes } from '@proto.ui/prototypes-base/textarea';
