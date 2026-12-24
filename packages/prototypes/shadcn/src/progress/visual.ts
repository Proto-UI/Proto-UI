import type { DefHandle } from '@proto.ui/core';
import { setupShadcnStyleSelection, type ShadcnStyleProps } from '../style-scope';

// shadcn-ui/ui@3d98900e, style-*.css .cn-progress*; independent
// new-york-v4/ui/progress.tsx. Existing h-3 compatibility paint is retained
// through Luma selection; this does not retroactively assign it provenance.
export function setupProgressStyle<
  Props extends ShadcnStyleProps,
  Exposes = Record<string, unknown>,
>(def: DefHandle<Props, Exposes>) {
  return setupShadcnStyleSelection(def, 'luma');
}
