// Canonical manifest of real Proto-UI prototype entries compiled into apps/www
// using @proto.ui/compiler. Every entry MUST point to a real 0.4-authoring
// source file in packages/prototypes/**.

export const COMPILED_WC_DIR = 'apps/www/src/generated/compiled/wc';

/**
 * @typedef {{
 *   readonly id: string;
 *   readonly source: string;
 *   readonly exportName: string;
 *   readonly componentName: string;
 *   readonly surface: 'code-example-tree' | 'site-command-wc';
 * }} CompiledWcEntry
 */

/** @type {readonly CompiledWcEntry[]} */
export const COMPILED_WC_ENTRIES = Object.freeze([
  // CodeExample / CodeFileBrowser tree icons (apps/www/src/components/code-example-tree.ts)
  {
    id: 'lucide-chevron-down-icon',
    source: 'packages/prototypes/lucide/src/icons/chevron-down.ts',
    exportName: 'default',
    componentName: 'LucideChevronDownIcon',
    surface: 'code-example-tree',
  },
  {
    id: 'lucide-chevron-right-icon',
    source: 'packages/prototypes/lucide/src/icons/chevron-right.ts',
    exportName: 'default',
    componentName: 'LucideChevronRightIcon',
    surface: 'code-example-tree',
  },
  {
    id: 'lucide-file-icon',
    source: 'packages/prototypes/lucide/src/icons/file.ts',
    exportName: 'default',
    componentName: 'LucideFileIcon',
    surface: 'code-example-tree',
  },
  {
    id: 'lucide-file-code-icon',
    source: 'packages/prototypes/lucide/src/icons/file-code.ts',
    exportName: 'default',
    componentName: 'LucideFileCodeIcon',
    surface: 'code-example-tree',
  },
  {
    id: 'lucide-file-braces-icon',
    source: 'packages/prototypes/lucide/src/icons/file-braces.ts',
    exportName: 'default',
    componentName: 'LucideFileBracesIcon',
    surface: 'code-example-tree',
  },
  {
    id: 'lucide-file-cog-icon',
    source: 'packages/prototypes/lucide/src/icons/file-cog.ts',
    exportName: 'default',
    componentName: 'LucideFileCogIcon',
    surface: 'code-example-tree',
  },
  {
    id: 'lucide-file-text-icon',
    source: 'packages/prototypes/lucide/src/icons/file-text.ts',
    exportName: 'default',
    componentName: 'LucideFileTextIcon',
    surface: 'code-example-tree',
  },
  {
    id: 'lucide-folder-icon',
    source: 'packages/prototypes/lucide/src/icons/folder.ts',
    exportName: 'default',
    componentName: 'LucideFolderIcon',
    surface: 'code-example-tree',
  },

  // Site-wide chrome command icons in WC runtime (Search, Copy, Contents)
  {
    id: 'lucide-search-icon',
    source: 'packages/prototypes/lucide/src/icons/search.ts',
    exportName: 'default',
    componentName: 'LucideSearchIcon',
    surface: 'site-command-wc',
  },
  {
    id: 'lucide-x-icon',
    source: 'packages/prototypes/lucide/src/icons/x.ts',
    exportName: 'default',
    componentName: 'LucideXIcon',
    surface: 'site-command-wc',
  },
  {
    id: 'lucide-arrow-right-icon',
    source: 'packages/prototypes/lucide/src/icons/arrow-right.ts',
    exportName: 'default',
    componentName: 'LucideArrowRightIcon',
    surface: 'site-command-wc',
  },
  {
    id: 'lucide-copy-icon',
    source: 'packages/prototypes/lucide/src/icons/copy.ts',
    exportName: 'default',
    componentName: 'LucideCopyIcon',
    surface: 'site-command-wc',
  },
  {
    id: 'lucide-loader-circle-icon',
    source: 'packages/prototypes/lucide/src/icons/loader-circle.ts',
    exportName: 'default',
    componentName: 'LucideLoaderCircleIcon',
    surface: 'site-command-wc',
  },
  {
    id: 'lucide-check-icon',
    source: 'packages/prototypes/lucide/src/icons/check.ts',
    exportName: 'default',
    componentName: 'LucideCheckIcon',
    surface: 'site-command-wc',
  },
  {
    id: 'lucide-circle-alert-icon',
    source: 'packages/prototypes/lucide/src/icons/circle-alert.ts',
    exportName: 'default',
    componentName: 'LucideCircleAlertIcon',
    surface: 'site-command-wc',
  },
  {
    id: 'lucide-list-icon',
    source: 'packages/prototypes/lucide/src/icons/list.ts',
    exportName: 'default',
    componentName: 'LucideListIcon',
    surface: 'site-command-wc',
  },
]);
