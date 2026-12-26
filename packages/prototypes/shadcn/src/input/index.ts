import type { Prototype } from '@proto.ui/core';
import root from './root.proto';
import type { ShadcnInputRootExposes, ShadcnInputRootProps } from './types';

export const ShadcnInputRoot: Prototype<ShadcnInputRootProps, ShadcnInputRootExposes> =
  root as unknown as Prototype<ShadcnInputRootProps, ShadcnInputRootExposes>;
export const shadcnInputRoot = ShadcnInputRoot;
export default ShadcnInputRoot;
export type { ShadcnInputRootExposes, ShadcnInputRootProps } from './types';
