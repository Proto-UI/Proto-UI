import type { Prototype } from '@proto.ui/core';
import root from './root.proto';
import type { ShadcnTextareaRootExposes, ShadcnTextareaRootProps } from './types';

export const ShadcnTextareaRoot: Prototype<ShadcnTextareaRootProps, ShadcnTextareaRootExposes> =
  root as unknown as Prototype<ShadcnTextareaRootProps, ShadcnTextareaRootExposes>;
export const shadcnTextareaRoot = ShadcnTextareaRoot;
export default ShadcnTextareaRoot;
export type { ShadcnTextareaRootExposes, ShadcnTextareaRootProps } from './types';
