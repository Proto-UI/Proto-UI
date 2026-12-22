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
 *   readonly surface:
 *     | 'code-example-tree'
 *     | 'site-command-wc'
 *     | 'previewer-wc'
 *     | 'compiled-interactive-ready';
 * }} CompiledWcEntry
 */

/**
 * Prototypes that are 0.4-authoring clean (0-diagnostic analysis + IR production)
 * and guarded against regressions, while awaiting compiler host lowering
 * before emitting native target files. (ShadcnSurfaceRoot promoted to full WC
 * compilation in Slice 1c / Wave 0B.)
 * @type {readonly Omit<CompiledWcEntry, 'surface'>[]}
 */
export const IR_ONLY_PROTOTYPE_ENTRIES = Object.freeze([
  // Web Components host-lowering currently fails closed on HTMLElement IDL
  // member collisions ("draggable" on BaseSwitchRoot, "hidden" on
  // BaseCollapsibleContent and BaseTabsContent). Guard their 0.4 analysis +
  // IR production against regressions until WC member collision lowering lands.
  {
    id: 'base-switch-root',
    source: 'packages/prototypes/base/src/switch/root.proto.ts',
    exportName: 'default',
    componentName: 'BaseSwitchRoot',
  },
  {
    id: 'base-tabs-content',
    source: 'packages/prototypes/base/src/tabs/content.proto.ts',
    exportName: 'default',
    componentName: 'BaseTabsContent',
  },
]);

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

  // Live interactive Base prototypes dogfooded directly in PrototypePreviewer WC
  {
    id: 'base-toggle',
    source: 'packages/prototypes/base/src/toggle/toggle.proto.ts',
    exportName: 'default',
    componentName: 'BaseToggle',
    surface: 'previewer-wc',
  },
  {
    id: 'base-async-region-root',
    source: 'packages/prototypes/base/src/async-region/root.proto.ts',
    exportName: 'default',
    componentName: 'BaseAsyncRegionRoot',
    surface: 'previewer-wc',
  },
  {
    id: 'base-surface-root',
    source: 'packages/prototypes/base/src/surface/root.proto.ts',
    exportName: 'default',
    componentName: 'BaseSurfaceRoot',
    surface: 'previewer-wc',
  },

  // Live styled interactive control dogfooded in PrototypePreviewer WC (Slice 1c)
  {
    id: 'brutalist-toggle',
    source: 'packages/prototypes/brutalist/src/toggle/toggle.proto.ts',
    exportName: 'default',
    componentName: 'BrutalistToggle',
    surface: 'previewer-wc',
  },

  // Live styled live-region roots and control labels dogfooded in PrototypePreviewer WC (Slice 1d)
  {
    id: 'brutalist-live-region-root',
    source: 'packages/prototypes/brutalist/src/live-region/root.proto.ts',
    exportName: 'default',
    componentName: 'BrutalistLiveRegionRoot',
    surface: 'previewer-wc',
  },
  {
    id: 'liquid-glass-live-region-root',
    source: 'packages/prototypes/liquid-glass/src/live-region/root.proto.ts',
    exportName: 'default',
    componentName: 'LiquidGlassLiveRegionRoot',
    surface: 'previewer-wc',
  },
  {
    id: 'duostrap-label-root',
    source: 'packages/prototypes/duostrap/src/label/root.proto.ts',
    exportName: 'default',
    componentName: 'DuostrapLabelRoot',
    surface: 'previewer-wc',
  },
  {
    id: 'liquid-glass-label-root',
    source: 'packages/prototypes/liquid-glass/src/label/root.proto.ts',
    exportName: 'default',
    componentName: 'LiquidGlassLabelRoot',
    surface: 'previewer-wc',
  },

  // Live demo Lucide icons dogfooded in PrototypePreviewer WC (Button, Toggle, Drawer demos)
  {
    id: 'lucide-bold-icon',
    source: 'packages/prototypes/lucide/src/icons/bold.ts',
    exportName: 'default',
    componentName: 'LucideBoldIcon',
    surface: 'previewer-wc',
  },
  {
    id: 'lucide-italic-icon',
    source: 'packages/prototypes/lucide/src/icons/italic.ts',
    exportName: 'default',
    componentName: 'LucideItalicIcon',
    surface: 'previewer-wc',
  },
  {
    id: 'lucide-underline-icon',
    source: 'packages/prototypes/lucide/src/icons/underline.ts',
    exportName: 'default',
    componentName: 'LucideUnderlineIcon',
    surface: 'previewer-wc',
  },
  {
    id: 'lucide-strikethrough-icon',
    source: 'packages/prototypes/lucide/src/icons/strikethrough.ts',
    exportName: 'default',
    componentName: 'LucideStrikethroughIcon',
    surface: 'previewer-wc',
  },
  {
    id: 'lucide-plus-icon',
    source: 'packages/prototypes/lucide/src/icons/plus.ts',
    exportName: 'default',
    componentName: 'LucidePlusIcon',
    surface: 'previewer-wc',
  },
  {
    id: 'lucide-minus-icon',
    source: 'packages/prototypes/lucide/src/icons/minus.ts',
    exportName: 'default',
    componentName: 'LucideMinusIcon',
    surface: 'previewer-wc',
  },

  // Compiled & drift-guarded interactive prototypes verified by compiled-execution
  // tests and staged for Slice 1c host-parity / style-scope cutover (not statically
  // imported in the client bundle until cutover).
  {
    id: 'base-button',
    source: 'packages/prototypes/base/src/button/button.proto.ts',
    exportName: 'default',
    componentName: 'BaseButton',
    surface: 'compiled-interactive-ready',
  },
  {
    id: 'shadcn-button',
    source: 'packages/prototypes/shadcn/src/button/button.proto.ts',
    exportName: 'default',
    componentName: 'ShadcnButton',
    surface: 'compiled-interactive-ready',
  },
  {
    id: 'shadcn-toggle',
    source: 'packages/prototypes/shadcn/src/toggle/toggle.proto.ts',
    exportName: 'default',
    componentName: 'ShadcnToggle',
    surface: 'compiled-interactive-ready',
  },
  {
    id: 'shadcn-surface-root',
    source: 'packages/prototypes/shadcn/src/surface/root.proto.ts',
    exportName: 'default',
    componentName: 'ShadcnSurfaceRoot',
    surface: 'compiled-interactive-ready',
  },
  {
    id: 'brutalist-surface-root',
    source: 'packages/prototypes/brutalist/src/surface/root.proto.ts',
    exportName: 'default',
    componentName: 'BrutalistSurfaceRoot',
    surface: 'compiled-interactive-ready',
  },
  {
    id: 'duostrap-surface-root',
    source: 'packages/prototypes/duostrap/src/surface/root.proto.ts',
    exportName: 'default',
    componentName: 'DuostrapSurfaceRoot',
    surface: 'compiled-interactive-ready',
  },
  {
    id: 'brutalist-button',
    source: 'packages/prototypes/brutalist/src/button/button.proto.ts',
    exportName: 'default',
    componentName: 'BrutalistButton',
    surface: 'compiled-interactive-ready',
  },
  {
    id: 'duostrap-button',
    source: 'packages/prototypes/duostrap/src/button/button.proto.ts',
    exportName: 'default',
    componentName: 'DuostrapButton',
    surface: 'compiled-interactive-ready',
  },
  {
    id: 'duostrap-toggle',
    source: 'packages/prototypes/duostrap/src/toggle/toggle.proto.ts',
    exportName: 'default',
    componentName: 'DuostrapToggle',
    surface: 'compiled-interactive-ready',
  },
  {
    id: 'liquid-glass-button',
    source: 'packages/prototypes/liquid-glass/src/button/button.proto.ts',
    exportName: 'default',
    componentName: 'LiquidGlassButton',
    surface: 'compiled-interactive-ready',
  },
  {
    id: 'liquid-glass-toggle',
    source: 'packages/prototypes/liquid-glass/src/toggle/toggle.proto.ts',
    exportName: 'default',
    componentName: 'LiquidGlassToggle',
    surface: 'compiled-interactive-ready',
  },
  {
    id: 'shadcn-style-scope',
    source: 'packages/prototypes/shadcn/src/style-scope/scope04.proto.ts',
    exportName: 'default',
    componentName: 'ShadcnStyleScope',
    surface: 'compiled-interactive-ready',
  },
  {
    id: 'brutalist-badge-root',
    source: 'packages/prototypes/brutalist/src/badge/root.proto.ts',
    exportName: 'default',
    componentName: 'BrutalistBadgeRoot',
    surface: 'compiled-interactive-ready',
  },
  {
    id: 'brutalist-card-root',
    source: 'packages/prototypes/brutalist/src/card/root.proto.ts',
    exportName: 'default',
    componentName: 'BrutalistCardRoot',
    surface: 'compiled-interactive-ready',
  },
  {
    id: 'brutalist-card-header',
    source: 'packages/prototypes/brutalist/src/card/header.proto.ts',
    exportName: 'default',
    componentName: 'BrutalistCardHeader',
    surface: 'compiled-interactive-ready',
  },
  {
    id: 'brutalist-card-content',
    source: 'packages/prototypes/brutalist/src/card/content.proto.ts',
    exportName: 'default',
    componentName: 'BrutalistCardContent',
    surface: 'compiled-interactive-ready',
  },
  {
    id: 'brutalist-card-footer',
    source: 'packages/prototypes/brutalist/src/card/footer.proto.ts',
    exportName: 'default',
    componentName: 'BrutalistCardFooter',
    surface: 'compiled-interactive-ready',
  },
  {
    id: 'shadcn-card-header',
    source: 'packages/prototypes/shadcn/src/card/header.proto.ts',
    exportName: 'default',
    componentName: 'ShadcnCardHeader',
    surface: 'compiled-interactive-ready',
  },
  {
    id: 'shadcn-card-content',
    source: 'packages/prototypes/shadcn/src/card/content.proto.ts',
    exportName: 'default',
    componentName: 'ShadcnCardContent',
    surface: 'compiled-interactive-ready',
  },
  {
    id: 'shadcn-card-footer',
    source: 'packages/prototypes/shadcn/src/card/footer.proto.ts',
    exportName: 'default',
    componentName: 'ShadcnCardFooter',
    surface: 'compiled-interactive-ready',
  },
  {
    id: 'base-text-root',
    source: 'packages/prototypes/base/src/text/root.proto.ts',
    exportName: 'default',
    componentName: 'BaseTextRoot',
    surface: 'compiled-interactive-ready',
  },
  {
    id: 'base-live-region-root',
    source: 'packages/prototypes/base/src/live-region/root.proto.ts',
    exportName: 'default',
    componentName: 'BaseLiveRegionRoot',
    surface: 'compiled-interactive-ready',
  },
  {
    id: 'base-label-root',
    source: 'packages/prototypes/base/src/label/root.proto.ts',
    exportName: 'default',
    componentName: 'BaseLabelRoot',
    surface: 'compiled-interactive-ready',
  },
  {
    id: 'brutalist-text-root',
    source: 'packages/prototypes/brutalist/src/text/root.proto.ts',
    exportName: 'default',
    componentName: 'BrutalistTextRoot',
    surface: 'compiled-interactive-ready',
  },
  {
    id: 'brutalist-label-root',
    source: 'packages/prototypes/brutalist/src/label/root.proto.ts',
    exportName: 'default',
    componentName: 'BrutalistLabelRoot',
    surface: 'compiled-interactive-ready',
  },
  {
    id: 'base-switch-thumb',
    source: 'packages/prototypes/base/src/switch/thumb.proto.ts',
    exportName: 'default',
    componentName: 'BaseSwitchThumb',
    surface: 'compiled-interactive-ready',
  },
  {
    id: 'base-tabs-root',
    source: 'packages/prototypes/base/src/tabs/root.proto.ts',
    exportName: 'default',
    componentName: 'BaseTabsRoot',
    surface: 'compiled-interactive-ready',
  },
  {
    id: 'base-tabs-list',
    source: 'packages/prototypes/base/src/tabs/list.proto.ts',
    exportName: 'default',
    componentName: 'BaseTabsList',
    surface: 'compiled-interactive-ready',
  },
  {
    id: 'base-tabs-trigger',
    source: 'packages/prototypes/base/src/tabs/trigger.proto.ts',
    exportName: 'default',
    componentName: 'BaseTabsTrigger',
    surface: 'compiled-interactive-ready',
  },
  {
    id: 'base-tabs-indicator',
    source: 'packages/prototypes/base/src/tabs/indicator.proto.ts',
    exportName: 'default',
    componentName: 'BaseTabsIndicator',
    surface: 'compiled-interactive-ready',
  },
  {
    id: 'base-scroll-area-root',
    source: 'packages/prototypes/base/src/scroll-area/root.proto.ts',
    exportName: 'default',
    componentName: 'BaseScrollAreaRoot',
    surface: 'compiled-interactive-ready',
  },
  {
    id: 'base-scroll-area-scrollbar',
    source: 'packages/prototypes/base/src/scroll-area/scrollbar.proto.ts',
    exportName: 'default',
    componentName: 'BaseScrollAreaScrollbar',
    surface: 'compiled-interactive-ready',
  },
  {
    id: 'base-scroll-area-thumb',
    source: 'packages/prototypes/base/src/scroll-area/thumb.proto.ts',
    exportName: 'default',
    componentName: 'BaseScrollAreaThumb',
    surface: 'compiled-interactive-ready',
  },
]);
