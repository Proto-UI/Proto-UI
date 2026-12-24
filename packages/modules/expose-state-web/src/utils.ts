import { mapOfficialSemanticName } from '@proto.ui/core/internal';

/**
 * The names belong to core, so that a static analyzer can reproduce them without depending on this
 * module; `packages/cli/test/prototype-style-tokens.test.ts` asserts that its copy stays identical.
 */
export { createExposeStateWebNameMap, OFFICIAL_EXPOSED_STATE_NAMES } from '@proto.ui/core/internal';

export function createExposeStateWebNativeVariantPolicy({ semantic }: { semantic?: string }) {
  const mapped = semantic ? mapOfficialSemanticName(semantic) : null;
  return mapped !== 'disabled' && mapped !== 'focused' && mapped !== 'focus-visible';
}
