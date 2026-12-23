import type { Prototype } from '@proto.ui/core';
import type { TextareaRootExposes } from '@proto.ui/prototypes-base/textarea';
import root from './root.proto';
import type { LiquidGlassTextareaMaterialProps } from './visual';

export type LiquidGlassTextareaRootProps = LiquidGlassTextareaMaterialProps;

export const textareaRoot: Prototype<LiquidGlassTextareaRootProps, TextareaRootExposes> =
  root as unknown as Prototype<LiquidGlassTextareaRootProps, TextareaRootExposes>;
export const liquidGlassTextareaRoot = textareaRoot;
export default textareaRoot;
export type * from '@proto.ui/prototypes-base/textarea';
