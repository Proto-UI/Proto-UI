import type { Prototype } from '@proto.ui/core';
import type { TextareaRootExposes, TextareaRootProps } from '@proto.ui/prototypes-base/textarea';
import root from './root.proto';

export type LiquidGlassTextareaRootProps = TextareaRootProps;

export const textareaRoot: Prototype<LiquidGlassTextareaRootProps, TextareaRootExposes> =
  root as unknown as Prototype<LiquidGlassTextareaRootProps, TextareaRootExposes>;
export const liquidGlassTextareaRoot = textareaRoot;
export default textareaRoot;
export type * from '@proto.ui/prototypes-base/textarea';
