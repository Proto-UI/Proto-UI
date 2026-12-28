import type { PrototypeUsageDefinition } from './code-example-types';
import { buildPagePrototypeUsage } from './prototype-usage-model';
import {
  PROTOTYPE_USAGE_NON_USAGE_FILES,
  PROTOTYPE_USAGE_PAGE_DATA,
} from './prototype-usage-page-data';

export { PROTOTYPE_USAGE_NON_USAGE_FILES, PROTOTYPE_USAGE_PAGE_DATA };

const rawSourceModules = import.meta.glob(
  [
    '../../../../packages/prototypes/*/src/**/*.proto.ts',
    '../../../../packages/prototypes/*/src/**/index.ts',
    // Only this example appears in the Usage inventory. The full icon
    // gallery has its own loader and needs no duplicate raw SSR modules.
    '../../../../packages/prototypes/lucide/src/icons/check.ts',
    '../../../../packages/prototypes/*/src/**/*family.ts',
    '../../../../packages/prototypes/*/src/**/*extensions.ts',
  ],
  { query: '?raw', import: 'default', eager: true }
) as Record<string, string>;

/** Repo-relative source path (`packages/prototypes/...`) -> exact raw file text. */
const rawByRepoPath: Record<string, string> = {};
for (const [key, value] of Object.entries(rawSourceModules)) {
  const normalized = key.replace(/^(?:\.\.\/)+/, '');
  rawByRepoPath[normalized] = value;
}

const definitionCache = new Map<string, PrototypeUsageDefinition>();

/**
 * Returns the shared, locale-neutral source-to-target Usage definition for a page key
 * (relative file path under `ui-libraries/` without `.mdx`, e.g. `shadcn/select`).
 */
export function getPrototypeUsage(pageKey: string): PrototypeUsageDefinition {
  const cached = definitionCache.get(pageKey);
  if (cached) return cached;
  const spec = PROTOTYPE_USAGE_PAGE_DATA[pageKey];
  if (!spec) {
    throw new Error(
      `[PrototypeUsageCatalog] Unknown Usage page key "${pageKey}". Expected one of ${Object.keys(PROTOTYPE_USAGE_PAGE_DATA).length} inventoried page keys.`
    );
  }
  const sourceCodeByPath: Record<string, string> = {};
  for (const ref of [spec.primarySource, ...spec.extraSources]) {
    const code = rawByRepoPath[ref.sourcePath];
    if (typeof code !== 'string') {
      throw new Error(
        `[PrototypeUsageCatalog] Source "${ref.sourcePath}" for page "${pageKey}" is not matched by the catalog's raw source globs.`
      );
    }
    sourceCodeByPath[ref.sourcePath] = code;
  }
  const definition = buildPagePrototypeUsage(spec, sourceCodeByPath);
  definitionCache.set(pageKey, definition);
  return definition;
}

export function listPrototypeUsagePageKeys(): string[] {
  return Object.keys(PROTOTYPE_USAGE_PAGE_DATA).sort();
}
