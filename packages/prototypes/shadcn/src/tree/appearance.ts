import { createContextKey } from '@proto.ui/core/authoring';
import type { ShadcnTreeAppearance } from './types';

export const TREE_APPEARANCE = createContextKey<ShadcnTreeAppearance>('shadcn-tree-appearance');
