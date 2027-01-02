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
 *     | 'site-command-wc'
 *     | 'site-native-controls'
 *     | 'library-card'
 *     | 'previewer-wc'
 *     | 'compiled-interactive-ready';
 * }} CompiledWcEntry
 */

export const PREVIEW_REGISTRY_FILE = 'previewer-registry.generated.ts';

// 默认接纳已发布的宿主。缺少同一声明图里的所有者时，整组留在 Adapter。
/** @param {CompiledWcEntry} entry */
export function isPreviewEntry(entry) {
  if (entry.surface !== 'compiled-interactive-ready') return true;
  // Select 缺 Root，ScrollArea 缺 Viewport，Switch 和 Collapsible 缺完整交互链。
  // Fieldset 还要向 Adapter Field 传播 disabled。Tabs 只接纳联编且无光学依赖的组。
  if (/-(select|scroll-area|switch|collapsible|fieldset)-/.test(entry.id)) return false;
  if (entry.id.includes('-tabs-')) return false; // 在 wc-registry 中与虚拟 Content 一起注册。
  return !entry.id.startsWith('liquid-glass-progress-'); // Track 需要光学 provider。
}

/** Explicit virtual Previewer registration, independent of framework admission.
 * @param {{ readonly id: string; readonly livePreviewWc?: boolean; readonly surface?: string }} entry
 */
export function isLiveVirtualPreviewWc(entry) {
  return !('surface' in entry) && entry.livePreviewWc === true;
}

const readoutFamilies = ['base', 'brutalist', 'duostrap', 'shadcn'];
const linkedResizable = familyEntries(
  ['duostrap', 'liquid-glass'],
  ['resizable/root', 'resizable/panel', 'resizable/handle']
);

// Keep framework preview modes on their existing host until each rollout is verified.
const glassResizable = linkedResizable.filter((entry) => entry.id.startsWith('liquid-glass-'));
export const GLASS_RESIZABLE_WC_ONLY_IDS = new Set(glassResizable.map((entry) => entry.id));

const linkedReadouts = [
  ...familyEntries(readoutFamilies, [
    'progress/root',
    'progress/track',
    'progress/label',
    'progress/indicator',
    'progress/value',
  ]),
  ...familyEntries(
    [...readoutFamilies, 'liquid-glass'],
    ['meter/root', 'meter/track', 'meter/label', 'meter/indicator', 'meter/value']
  ),
];

/** @param {CompiledWcEntry} entry */
export function previewId(entry) {
  return entry.id === 'shadcn-input-shell-root' ? 'shadcn-input-shell' : entry.id;
}

/** @param {string} relativeSource */
function prototypeEntry(relativeSource) {
  const id = relativeSource.replace('/src/', '-').replaceAll('/', '-');
  return {
    id,
    source: `packages/prototypes/${relativeSource}.proto.ts`,
    exportName: 'default',
    componentName: id
      .split('-')
      .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
      .join(''),
  };
}

const STYLED = ['brutalist', 'duostrap', 'liquid-glass', 'shadcn'];
const FAMILIES = ['base', ...STYLED];

/** @param {string[]} families @param {string[]} parts */
function familyEntries(families, parts) {
  return families.flatMap((family) => parts.map((part) => prototypeEntry(`${family}/src/${part}`)));
}

// Keep the optical surface on the Adapter material sink even though it emits.
export const IR_ONLY_PROTOTYPE_ENTRIES = Object.freeze([
  prototypeEntry('liquid-glass/src/surface/root'),
]);

// 这些组件在构建时联编。混合树的注册仍由 isPreviewEntry 单独决定。
export const VIRTUAL_PREVIEW_ENTRIES = Object.freeze([
  ...glassResizable,
  ...familyEntries(FAMILIES, [
    'alert-dialog/action',
    'alert-dialog/cancel',
    'autocomplete/empty',
    'autocomplete/group',
    'autocomplete/label',
    'autocomplete/separator',
    'autocomplete/trigger',
    'calendar/caption',
    'calendar/weekdays',
    'combobox/chip-remove',
    'combobox/chips',
    'combobox/empty',
    'combobox/group',
    'combobox/label',
    'combobox/separator',
    'combobox/trigger',
    'command/empty',
    'command/group',
    'command/label',
    'command/separator',
    'dialog/close',
    'field/error',
    'field/label',
    'field/validity',
    'number-field/decrement',
    'number-field/increment',
    'tooltip/content',
    'tooltip/group',
    'tooltip/root',
    'virtual-list/content',
    'accordion/heading',
    'accordion/item',
    'accordion/root',
    'accordion/trigger',
    'alert-dialog/description',
    'alert-dialog/title',
    'carousel/next',
    'carousel/previous',
    'checkbox-group/all',
    'checkbox-group/item',
    'collapsible/content',
    'date-picker/content',
    'dialog/description',
    'dialog/title',
    'drawer/description',
    'drawer/title',
    'dropdown/group',
    'dropdown/label',
    'dropdown/separator',
    'dropdown/shortcut',
    'dropdown/trigger',
    'field/description',
    'fieldset/root',
    'form/reset',
    'form/submit',
    'hover-card/content',
    'hover-card/root',
    'hover-card/trigger',
    'message-scroller/jump',
    'popover/content',
    'popover/description',
    'popover/root',
    'popover/title',
    'radio-group/indicator',
    'select/value',
    'slider/indicator',
    'slider/label',
    'slider/root',
    'slider/value',
    'tabs/content',
    'toast/action',
    'toast/close',
    'toast/description',
    'toast/title',
    'toggle-group/item',
    'toggle-group/root',
    'toolbar/button',
    'toolbar/root',
    'toolbar/separator',
    'scroll-area/viewport',
    'tree/group',
    'tree/item',
    'tree/root',
    'tree/toggle',
  ]).map((entry) =>
    entry.id === 'brutalist-select-value' ? { ...entry, livePreviewWc: true } : entry
  ),
  // This project's Select keeps one complete five-part Web group; the default
  // Content remains available from the library for Adapter/native consumers.
  ...familyEntries(['brutalist'], ['select/root', 'select/trigger', 'select/item']).map(
    (entry) => ({
      ...entry,
      livePreviewWc: true,
    })
  ),
  {
    ...prototypeEntry('brutalist/src/select/content'),
    exportName: 'webRetainedSelectContent',
    livePreviewWc: true,
  },
  ...familyEntries(['liquid-glass'], ['progress/root', 'progress/indicator']),
  ...familyEntries(['base', 'brutalist', 'duostrap', 'liquid-glass'], ['slider/thumb']),
  ...familyEntries(['base', 'brutalist', 'duostrap'], ['slider/track']),
  ...familyEntries(['base', 'liquid-glass', 'shadcn'], ['accordion/content']),
  ...familyEntries(
    ['base', 'brutalist', 'duostrap', 'shadcn'],
    ['popover/close', 'popover/trigger']
  ),
  ...familyEntries(['base', 'duostrap', 'liquid-glass'], ['switch/root']),
  ...familyEntries(['base', 'liquid-glass'], ['toggle-group/indicator']),
  ...familyEntries(['base'], ['drawer/footer', 'drawer/header']),
  ...familyEntries(
    ['base', 'duostrap', 'liquid-glass', 'shadcn'],
    ['dialog/trigger', 'drawer/close', 'drawer/trigger']
  ),
  ...familyEntries(FAMILIES, ['alert-dialog/trigger', 'tooltip/trigger']),
  ...familyEntries(['brutalist', 'liquid-glass', 'shadcn'], ['drawer/header']),
  ...familyEntries(['duostrap', 'shadcn'], ['dialog/close-icon']),
  ...familyEntries(['liquid-glass'], ['popover/close', 'popover/trigger']),
  prototypeEntry('shadcn/src/input-shell/control'),
  prototypeEntry('shadcn/src/tabs/trigger'),
  prototypeEntry('shadcn/src/command/input-wrapper'),
  ...['rotate-ccw', 'send-horizontal', 'sparkles'].map((icon) => ({
    ...prototypeEntry(`lucide/src/${icon}/icon`),
    source: `packages/prototypes/lucide/src/icons/${icon}.ts`,
  })),
  {
    ...prototypeEntry('base/src/native-file-input/root'),
    id: 'base-native-file-input',
    componentName: 'BaseNativeFileInput',
  },
]);

// Slot-only chrome and decorative separators with no compound state or relations.
export const PREVIEW_LAYOUT_ENTRIES = Object.freeze([
  prototypeEntry('base/src/input-otp/separator'),
  prototypeEntry('brutalist/src/alert-dialog/footer'),
  prototypeEntry('brutalist/src/alert-dialog/header'),
  prototypeEntry('brutalist/src/dialog/footer'),
  prototypeEntry('brutalist/src/dialog/header'),
  prototypeEntry('brutalist/src/drawer/footer'),
  prototypeEntry('brutalist/src/input-otp/separator'),
  prototypeEntry('duostrap/src/alert-dialog/footer'),
  prototypeEntry('duostrap/src/dialog/footer'),
  prototypeEntry('duostrap/src/dialog/header'),
  prototypeEntry('duostrap/src/drawer/footer'),
  prototypeEntry('duostrap/src/drawer/header'),
  prototypeEntry('duostrap/src/input-otp/separator'),
  prototypeEntry('liquid-glass/src/drawer/footer'),
  prototypeEntry('liquid-glass/src/input-otp/separator'),
  prototypeEntry('shadcn/src/alert-dialog/footer'),
  prototypeEntry('shadcn/src/alert-dialog/header'),
  prototypeEntry('shadcn/src/dialog/footer'),
  prototypeEntry('shadcn/src/dialog/header'),
  prototypeEntry('shadcn/src/drawer/footer'),
  prototypeEntry('shadcn/src/input-otp/separator'),
]);

// Check the complete source closure, including helpers, before introducing a live host.
export const ISOLATED_PREVIEW_ENTRIES = Object.freeze([
  ...PREVIEW_LAYOUT_ENTRIES,
  prototypeEntry('brutalist/src/image/root'),
  {
    id: 'base-selectable-row',
    source: 'packages/prototypes/base/src/selectable-row/root.proto.ts',
    exportName: 'default',
    componentName: 'BaseSelectableRow',
  },
]);

/** @type {readonly CompiledWcEntry[]} */
export const COMPILED_WC_ENTRIES = Object.freeze([
  ...[
    ...familyEntries(FAMILIES, ['input/root', 'textarea/root']),
    ...familyEntries(['liquid-glass'], ['checkbox/root']),
    ...linkedResizable.filter((entry) => !GLASS_RESIZABLE_WC_ONLY_IDS.has(entry.id)),
    ...familyEntries(FAMILIES, ['meter/root']),
    ...familyEntries(readoutFamilies, ['progress/root']),
    ...familyEntries(['brutalist', 'duostrap', 'shadcn'], ['progress/indicator']),
  ].map((entry) => ({ ...entry, surface: /** @type {const} */ ('previewer-wc') })),
  ...ISOLATED_PREVIEW_ENTRIES.map((entry) => ({
    ...entry,
    surface: /** @type {const} */ ('previewer-wc'),
  })),
  // ── Live: icons of the demos (8) ──────────────────────────────────────────
  {
    id: 'lucide-chevron-down-icon',
    source: 'packages/prototypes/lucide/src/icons/chevron-down.ts',
    exportName: 'default',
    componentName: 'LucideChevronDownIcon',
    surface: 'previewer-wc',
  },
  {
    id: 'lucide-chevron-right-icon',
    source: 'packages/prototypes/lucide/src/icons/chevron-right.ts',
    exportName: 'default',
    componentName: 'LucideChevronRightIcon',
    surface: 'previewer-wc',
  },
  {
    id: 'lucide-file-icon',
    source: 'packages/prototypes/lucide/src/icons/file.ts',
    exportName: 'default',
    componentName: 'LucideFileIcon',
    surface: 'previewer-wc',
  },
  {
    id: 'lucide-file-code-icon',
    source: 'packages/prototypes/lucide/src/icons/file-code.ts',
    exportName: 'default',
    componentName: 'LucideFileCodeIcon',
    surface: 'previewer-wc',
  },
  {
    id: 'lucide-file-braces-icon',
    source: 'packages/prototypes/lucide/src/icons/file-braces.ts',
    exportName: 'default',
    componentName: 'LucideFileBracesIcon',
    surface: 'previewer-wc',
  },
  {
    id: 'lucide-file-cog-icon',
    source: 'packages/prototypes/lucide/src/icons/file-cog.ts',
    exportName: 'default',
    componentName: 'LucideFileCogIcon',
    surface: 'previewer-wc',
  },
  {
    id: 'lucide-file-text-icon',
    source: 'packages/prototypes/lucide/src/icons/file-text.ts',
    exportName: 'default',
    componentName: 'LucideFileTextIcon',
    surface: 'previewer-wc',
  },
  {
    id: 'lucide-folder-icon',
    source: 'packages/prototypes/lucide/src/icons/folder.ts',
    exportName: 'default',
    componentName: 'LucideFolderIcon',
    surface: 'previewer-wc',
  },

  // ── Live: Site-wide chrome command icons in WC runtime (8) ─────────────────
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

  // ── Live: Demo Lucide icons in PrototypePreviewer WC (25 — 100% coverage) ──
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
  ...[
    ['lucide-archive-icon', 'archive', 'LucideArchiveIcon'],
    ['lucide-arrow-down-icon', 'arrow-down', 'LucideArrowDownIcon'],
    ['lucide-arrow-left-icon', 'arrow-left', 'LucideArrowLeftIcon'],
    ['lucide-arrow-up-icon', 'arrow-up', 'LucideArrowUpIcon'],
    ['lucide-calendar-icon', 'calendar', 'LucideCalendarIcon'],
    ['lucide-chart-bar-icon', 'chart-bar', 'LucideChartBarIcon'],
    ['lucide-chevron-left-icon', 'chevron-left', 'LucideChevronLeftIcon'],
    ['lucide-chevron-up-icon', 'chevron-up', 'LucideChevronUpIcon'],
    ['lucide-circle-check-icon', 'circle-check', 'LucideCircleCheckIcon'],
    ['lucide-circle-dot-icon', 'circle-dot', 'LucideCircleDotIcon'],
    ['lucide-circle-icon', 'circle', 'LucideCircleIcon'],
    ['lucide-ellipsis-icon', 'ellipsis', 'LucideEllipsisIcon'],
    ['lucide-external-link-icon', 'external-link', 'LucideExternalLinkIcon'],
    ['lucide-layout-grid-icon', 'layout-grid', 'LucideLayoutGridIcon'],
    ['lucide-pencil-icon', 'pencil', 'LucidePencilIcon'],
    ['lucide-scissors-icon', 'scissors', 'LucideScissorsIcon'],
    ['lucide-share-icon', 'share', 'LucideShareIcon'],
    ['lucide-star-icon', 'star', 'LucideStarIcon'],
    ['lucide-trash-icon', 'trash', 'LucideTrashIcon'],
  ].map(([id, iconName, componentName]) => ({
    id,
    source: `packages/prototypes/lucide/src/icons/${iconName}.ts`,
    exportName: 'default',
    componentName,
    surface: /** @type {const} */ ('previewer-wc'),
  })),

  // ── Live: Base interactive, passive & media prototypes (7) ─────────────────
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
  {
    id: 'base-text-root',
    source: 'packages/prototypes/base/src/text/root.proto.ts',
    exportName: 'default',
    componentName: 'BaseTextRoot',
    surface: 'previewer-wc',
  },
  {
    id: 'base-label-root',
    source: 'packages/prototypes/base/src/label/root.proto.ts',
    exportName: 'default',
    componentName: 'BaseLabelRoot',
    surface: 'previewer-wc',
  },
  {
    id: 'base-separator-root',
    source: 'packages/prototypes/base/src/separator/root.proto.ts',
    exportName: 'default',
    componentName: 'BaseSeparatorRoot',
    surface: 'previewer-wc',
  },
  {
    id: 'base-image-root',
    source: 'packages/prototypes/base/src/image/root.proto.ts',
    exportName: 'default',
    componentName: 'BaseImageRoot',
    surface: 'previewer-wc',
  },

  // Styled toggles
  {
    id: 'shadcn-toggle',
    source: 'packages/prototypes/shadcn/src/toggle/toggle.proto.ts',
    exportName: 'default',
    componentName: 'ShadcnToggle',
    surface: 'previewer-wc',
  },
  {
    id: 'brutalist-toggle',
    source: 'packages/prototypes/brutalist/src/toggle/toggle.proto.ts',
    exportName: 'default',
    componentName: 'BrutalistToggle',
    surface: 'previewer-wc',
  },
  {
    id: 'duostrap-toggle',
    source: 'packages/prototypes/duostrap/src/toggle/toggle.proto.ts',
    exportName: 'default',
    componentName: 'DuostrapToggle',
    surface: 'previewer-wc',
  },
  {
    id: 'liquid-glass-toggle',
    source: 'packages/prototypes/liquid-glass/src/toggle/toggle.proto.ts',
    exportName: 'default',
    componentName: 'LiquidGlassToggle',
    surface: 'compiled-interactive-ready',
  },

  // ── Live: Styled Surfaces & AsyncRegions across all 4 families (7) ─────────
  {
    id: 'shadcn-surface-root',
    source: 'packages/prototypes/shadcn/src/surface/root.proto.ts',
    exportName: 'default',
    componentName: 'ShadcnSurfaceRoot',
    surface: 'previewer-wc',
  },
  {
    id: 'brutalist-surface-root',
    source: 'packages/prototypes/brutalist/src/surface/root.proto.ts',
    exportName: 'default',
    componentName: 'BrutalistSurfaceRoot',
    surface: 'previewer-wc',
  },
  {
    id: 'duostrap-surface-root',
    source: 'packages/prototypes/duostrap/src/surface/root.proto.ts',
    exportName: 'default',
    componentName: 'DuostrapSurfaceRoot',
    surface: 'previewer-wc',
  },
  {
    id: 'shadcn-async-region-root',
    source: 'packages/prototypes/shadcn/src/async-region/root.proto.ts',
    exportName: 'default',
    componentName: 'ShadcnAsyncRegionRoot',
    surface: 'previewer-wc',
  },
  {
    id: 'brutalist-async-region-root',
    source: 'packages/prototypes/brutalist/src/async-region/root.proto.ts',
    exportName: 'default',
    componentName: 'BrutalistAsyncRegionRoot',
    surface: 'previewer-wc',
  },
  {
    id: 'duostrap-async-region-root',
    source: 'packages/prototypes/duostrap/src/async-region/root.proto.ts',
    exportName: 'default',
    componentName: 'DuostrapAsyncRegionRoot',
    surface: 'previewer-wc',
  },
  {
    id: 'liquid-glass-async-region-root',
    source: 'packages/prototypes/liquid-glass/src/async-region/root.proto.ts',
    exportName: 'default',
    componentName: 'LiquidGlassAsyncRegionRoot',
    surface: 'previewer-wc',
  },

  // ── Live: Styled Text, LiveRegion & Label roots (6) ────────────────────────
  {
    id: 'brutalist-text-root',
    source: 'packages/prototypes/brutalist/src/text/root.proto.ts',
    exportName: 'default',
    componentName: 'BrutalistTextRoot',
    surface: 'previewer-wc',
  },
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
    id: 'brutalist-label-root',
    source: 'packages/prototypes/brutalist/src/label/root.proto.ts',
    exportName: 'default',
    componentName: 'BrutalistLabelRoot',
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

  // ── Live: Brutalist Badge, Card (4/4), Skeleton, Spinner & Shadcn Card parts (10)
  {
    id: 'brutalist-badge-root',
    source: 'packages/prototypes/brutalist/src/badge/root.proto.ts',
    exportName: 'default',
    componentName: 'BrutalistBadgeRoot',
    surface: 'previewer-wc',
  },
  {
    id: 'brutalist-card-root',
    source: 'packages/prototypes/brutalist/src/card/root.proto.ts',
    exportName: 'default',
    componentName: 'BrutalistCardRoot',
    surface: 'previewer-wc',
  },
  {
    id: 'brutalist-card-header',
    source: 'packages/prototypes/brutalist/src/card/header.proto.ts',
    exportName: 'default',
    componentName: 'BrutalistCardHeader',
    surface: 'previewer-wc',
  },
  {
    id: 'brutalist-card-content',
    source: 'packages/prototypes/brutalist/src/card/content.proto.ts',
    exportName: 'default',
    componentName: 'BrutalistCardContent',
    surface: 'previewer-wc',
  },
  {
    id: 'brutalist-card-footer',
    source: 'packages/prototypes/brutalist/src/card/footer.proto.ts',
    exportName: 'default',
    componentName: 'BrutalistCardFooter',
    surface: 'previewer-wc',
  },
  {
    id: 'brutalist-skeleton-root',
    source: 'packages/prototypes/brutalist/src/skeleton/root.proto.ts',
    exportName: 'default',
    componentName: 'BrutalistSkeletonRoot',
    surface: 'previewer-wc',
  },
  {
    id: 'brutalist-spinner-root',
    source: 'packages/prototypes/brutalist/src/spinner/root.proto.ts',
    exportName: 'default',
    componentName: 'BrutalistSpinnerRoot',
    surface: 'previewer-wc',
  },
  {
    id: 'shadcn-card-header',
    source: 'packages/prototypes/shadcn/src/card/header.proto.ts',
    exportName: 'default',
    componentName: 'ShadcnCardHeader',
    surface: 'previewer-wc',
  },
  {
    id: 'shadcn-card-content',
    source: 'packages/prototypes/shadcn/src/card/content.proto.ts',
    exportName: 'default',
    componentName: 'ShadcnCardContent',
    surface: 'previewer-wc',
  },
  {
    id: 'shadcn-card-footer',
    source: 'packages/prototypes/shadcn/src/card/footer.proto.ts',
    exportName: 'default',
    componentName: 'ShadcnCardFooter',
    surface: 'previewer-wc',
  },

  // Display and layout roots
  ...[
    ['shadcn-text-root', 'shadcn/src/text/root.proto.ts', 'ShadcnTextRoot'],
    ['shadcn-live-region-root', 'shadcn/src/live-region/root.proto.ts', 'ShadcnLiveRegionRoot'],
    ['shadcn-input-shell-root', 'shadcn/src/input-shell/root.proto.ts', 'ShadcnInputShellRoot'],
    ['duostrap-text-root', 'duostrap/src/text/root.proto.ts', 'DuostrapTextRoot'],
    [
      'duostrap-live-region-root',
      'duostrap/src/live-region/root.proto.ts',
      'DuostrapLiveRegionRoot',
    ],
    ['liquid-glass-text-root', 'liquid-glass/src/text/root.proto.ts', 'LiquidGlassTextRoot'],
    ['brutalist-separator-root', 'brutalist/src/separator/root.proto.ts', 'BrutalistSeparatorRoot'],
    ['duostrap-separator-root', 'duostrap/src/separator/root.proto.ts', 'DuostrapSeparatorRoot'],
    [
      'liquid-glass-separator-root',
      'liquid-glass/src/separator/root.proto.ts',
      'LiquidGlassSeparatorRoot',
    ],
    ['shadcn-separator-root', 'shadcn/src/separator/root.proto.ts', 'ShadcnSeparatorRoot'],
    ['shadcn-image-root', 'shadcn/src/image/root.proto.ts', 'ShadcnImageRoot'],
    ['liquid-glass-image-root', 'liquid-glass/src/image/root.proto.ts', 'LiquidGlassImageRoot'],
  ].map(([id, relativeSource, componentName]) => ({
    id,
    source: `packages/prototypes/${relativeSource}`,
    exportName: 'default',
    componentName,
    surface: /** @type {const} */ ('previewer-wc'),
  })),

  {
    id: 'duostrap-image-root',
    source: 'packages/prototypes/duostrap/src/image/root.proto.ts',
    exportName: 'default',
    componentName: 'DuostrapImageRoot',
    surface: 'previewer-wc',
  },
  {
    id: 'base-checkbox-root',
    source: 'packages/prototypes/base/src/checkbox/root.proto.ts',
    exportName: 'default',
    componentName: 'BaseCheckboxRoot',
    surface: 'compiled-interactive-ready',
  },
  {
    id: 'base-fieldset-legend',
    source: 'packages/prototypes/base/src/fieldset/legend.proto.ts',
    exportName: 'default',
    componentName: 'BaseFieldsetLegend',
    surface: 'compiled-interactive-ready',
  },
  {
    id: 'base-fieldset-description',
    source: 'packages/prototypes/base/src/fieldset/description.proto.ts',
    exportName: 'default',
    componentName: 'BaseFieldsetDescription',
    surface: 'compiled-interactive-ready',
  },
  ...[
    ['shadcn-fieldset-legend', 'shadcn/src/fieldset/legend.proto.ts', 'ShadcnFieldsetLegend'],
    [
      'shadcn-fieldset-description',
      'shadcn/src/fieldset/description.proto.ts',
      'ShadcnFieldsetDescription',
    ],
    [
      'brutalist-fieldset-legend',
      'brutalist/src/fieldset/legend.proto.ts',
      'BrutalistFieldsetLegend',
    ],
    [
      'brutalist-fieldset-description',
      'brutalist/src/fieldset/description.proto.ts',
      'BrutalistFieldsetDescription',
    ],
    ['duostrap-fieldset-legend', 'duostrap/src/fieldset/legend.proto.ts', 'DuostrapFieldsetLegend'],
    [
      'duostrap-fieldset-description',
      'duostrap/src/fieldset/description.proto.ts',
      'DuostrapFieldsetDescription',
    ],
    [
      'liquid-glass-fieldset-legend',
      'liquid-glass/src/fieldset/legend.proto.ts',
      'LiquidGlassFieldsetLegend',
    ],
    [
      'liquid-glass-fieldset-rows',
      'liquid-glass/src/fieldset/rows.proto.ts',
      'LiquidGlassFieldsetRows',
    ],
    [
      'liquid-glass-fieldset-description',
      'liquid-glass/src/fieldset/description.proto.ts',
      'LiquidGlassFieldsetDescription',
    ],
  ].map(([id, relativeSource, componentName]) => ({
    id,
    source: `packages/prototypes/${relativeSource}`,
    exportName: 'default',
    componentName,
    surface: /** @type {const} */ ('compiled-interactive-ready'),
  })),
  ...[
    ['brutalist-tabs-list', 'brutalist/src/tabs/list.proto.ts', 'BrutalistTabsList'],
    ['brutalist-tabs-trigger', 'brutalist/src/tabs/trigger.proto.ts', 'BrutalistTabsTrigger'],
    ['duostrap-tabs-list', 'duostrap/src/tabs/list.proto.ts', 'DuostrapTabsList'],
    ['duostrap-tabs-trigger', 'duostrap/src/tabs/trigger.proto.ts', 'DuostrapTabsTrigger'],
    ['shadcn-tabs-list', 'shadcn/src/tabs/list.proto.ts', 'ShadcnTabsList'],
  ].map(([id, relativeSource, componentName]) => ({
    id,
    source: `packages/prototypes/${relativeSource}`,
    exportName: 'default',
    componentName,
    surface: /** @type {const} */ ('compiled-interactive-ready'),
  })),

  // Standalone outputs can also supply the types for linked groups.
  {
    id: 'base-checkbox-indicator',
    source: 'packages/prototypes/base/src/checkbox/indicator.proto.ts',
    exportName: 'default',
    componentName: 'BaseCheckboxIndicator',
    surface: 'compiled-interactive-ready',
  },
  {
    id: 'brutalist-checkbox-indicator',
    source: 'packages/prototypes/brutalist/src/checkbox/indicator.proto.ts',
    exportName: 'default',
    componentName: 'BrutalistCheckboxIndicator',
    surface: 'compiled-interactive-ready',
  },
  {
    id: 'duostrap-checkbox-indicator',
    source: 'packages/prototypes/duostrap/src/checkbox/indicator.proto.ts',
    exportName: 'default',
    componentName: 'DuostrapCheckboxIndicator',
    surface: 'compiled-interactive-ready',
  },
  {
    id: 'liquid-glass-checkbox-indicator',
    source: 'packages/prototypes/liquid-glass/src/checkbox/indicator.proto.ts',
    exportName: 'default',
    componentName: 'LiquidGlassCheckboxIndicator',
    surface: 'compiled-interactive-ready',
  },
  {
    id: 'shadcn-checkbox-indicator',
    source: 'packages/prototypes/shadcn/src/checkbox/indicator.proto.ts',
    exportName: 'default',
    componentName: 'ShadcnCheckboxIndicator',
    surface: 'compiled-interactive-ready',
  },
  {
    id: 'shadcn-card-root',
    source: 'packages/prototypes/shadcn/src/card/root.proto.ts',
    exportName: 'default',
    componentName: 'ShadcnCardRoot',
    surface: 'library-card',
  },
  // The site shell registers the four styled Buttons as wc-site-<family>-button.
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
    surface: 'site-native-controls',
  },
  {
    id: 'brutalist-button',
    source: 'packages/prototypes/brutalist/src/button/button.proto.ts',
    exportName: 'default',
    componentName: 'BrutalistButton',
    surface: 'site-native-controls',
  },
  {
    id: 'duostrap-button',
    source: 'packages/prototypes/duostrap/src/button/button.proto.ts',
    exportName: 'default',
    componentName: 'DuostrapButton',
    surface: 'site-native-controls',
  },
  {
    id: 'liquid-glass-button',
    source: 'packages/prototypes/liquid-glass/src/button/button.proto.ts',
    exportName: 'default',
    componentName: 'LiquidGlassButton',
    surface: 'site-native-controls',
  },
  // Select bridge parts. The site has no complete compiled Select group.
  {
    id: 'base-select-group',
    source: 'packages/prototypes/base/src/select/group.proto.ts',
    exportName: 'default',
    componentName: 'BaseSelectGroup',
    surface: 'compiled-interactive-ready',
  },
  {
    id: 'base-select-item-text',
    source: 'packages/prototypes/base/src/select/item-text.proto.ts',
    exportName: 'default',
    componentName: 'BaseSelectItemText',
    surface: 'compiled-interactive-ready',
  },
  {
    id: 'base-select-label',
    source: 'packages/prototypes/base/src/select/label.proto.ts',
    exportName: 'default',
    componentName: 'BaseSelectLabel',
    surface: 'compiled-interactive-ready',
  },
  {
    id: 'base-select-separator',
    source: 'packages/prototypes/base/src/select/separator.proto.ts',
    exportName: 'default',
    componentName: 'BaseSelectSeparator',
    surface: 'compiled-interactive-ready',
  },
  {
    id: 'base-select-surface',
    source: 'packages/prototypes/base/src/select/surface.proto.ts',
    exportName: 'default',
    componentName: 'BaseSelectSurface',
    surface: 'compiled-interactive-ready',
  },
  {
    id: 'base-select-viewport',
    source: 'packages/prototypes/base/src/select/viewport.proto.ts',
    exportName: 'default',
    componentName: 'BaseSelectViewport',
    surface: 'compiled-interactive-ready',
  },
  {
    id: 'shadcn-select-group',
    source: 'packages/prototypes/shadcn/src/select/group.proto.ts',
    exportName: 'default',
    componentName: 'ShadcnSelectGroup',
    surface: 'compiled-interactive-ready',
  },
  {
    id: 'shadcn-select-item-text',
    source: 'packages/prototypes/shadcn/src/select/item-text.proto.ts',
    exportName: 'default',
    componentName: 'ShadcnSelectItemText',
    surface: 'compiled-interactive-ready',
  },
  {
    id: 'shadcn-select-label',
    source: 'packages/prototypes/shadcn/src/select/label.proto.ts',
    exportName: 'default',
    componentName: 'ShadcnSelectLabel',
    surface: 'compiled-interactive-ready',
  },
  {
    id: 'shadcn-select-separator',
    source: 'packages/prototypes/shadcn/src/select/separator.proto.ts',
    exportName: 'default',
    componentName: 'ShadcnSelectSeparator',
    surface: 'compiled-interactive-ready',
  },
  {
    id: 'shadcn-select-viewport',
    source: 'packages/prototypes/shadcn/src/select/viewport.proto.ts',
    exportName: 'default',
    componentName: 'ShadcnSelectViewport',
    surface: 'compiled-interactive-ready',
  },
  {
    id: 'duostrap-select-group',
    source: 'packages/prototypes/duostrap/src/select/group.proto.ts',
    exportName: 'default',
    componentName: 'DuostrapSelectGroup',
    surface: 'compiled-interactive-ready',
  },
  {
    id: 'duostrap-select-item-text',
    source: 'packages/prototypes/duostrap/src/select/item-text.proto.ts',
    exportName: 'default',
    componentName: 'DuostrapSelectItemText',
    surface: 'compiled-interactive-ready',
  },
  {
    id: 'duostrap-select-label',
    source: 'packages/prototypes/duostrap/src/select/label.proto.ts',
    exportName: 'default',
    componentName: 'DuostrapSelectLabel',
    surface: 'compiled-interactive-ready',
  },
  {
    id: 'duostrap-select-separator',
    source: 'packages/prototypes/duostrap/src/select/separator.proto.ts',
    exportName: 'default',
    componentName: 'DuostrapSelectSeparator',
    surface: 'compiled-interactive-ready',
  },
  {
    id: 'duostrap-select-surface',
    source: 'packages/prototypes/duostrap/src/select/surface.proto.ts',
    exportName: 'default',
    componentName: 'DuostrapSelectSurface',
    surface: 'compiled-interactive-ready',
  },
  {
    id: 'duostrap-select-viewport',
    source: 'packages/prototypes/duostrap/src/select/viewport.proto.ts',
    exportName: 'default',
    componentName: 'DuostrapSelectViewport',
    surface: 'compiled-interactive-ready',
  },
  {
    id: 'liquid-glass-select-group',
    source: 'packages/prototypes/liquid-glass/src/select/group.proto.ts',
    exportName: 'default',
    componentName: 'LiquidGlassSelectGroup',
    surface: 'compiled-interactive-ready',
  },
  {
    id: 'liquid-glass-select-item-text',
    source: 'packages/prototypes/liquid-glass/src/select/item-text.proto.ts',
    exportName: 'default',
    componentName: 'LiquidGlassSelectItemText',
    surface: 'compiled-interactive-ready',
  },
  {
    id: 'liquid-glass-select-label',
    source: 'packages/prototypes/liquid-glass/src/select/label.proto.ts',
    exportName: 'default',
    componentName: 'LiquidGlassSelectLabel',
    surface: 'compiled-interactive-ready',
  },
  {
    id: 'liquid-glass-select-separator',
    source: 'packages/prototypes/liquid-glass/src/select/separator.proto.ts',
    exportName: 'default',
    componentName: 'LiquidGlassSelectSeparator',
    surface: 'compiled-interactive-ready',
  },
  {
    id: 'liquid-glass-select-surface',
    source: 'packages/prototypes/liquid-glass/src/select/surface.proto.ts',
    exportName: 'default',
    componentName: 'LiquidGlassSelectSurface',
    surface: 'compiled-interactive-ready',
  },
  {
    id: 'liquid-glass-select-viewport',
    source: 'packages/prototypes/liquid-glass/src/select/viewport.proto.ts',
    exportName: 'default',
    componentName: 'LiquidGlassSelectViewport',
    surface: 'compiled-interactive-ready',
  },
  {
    id: 'base-live-region-root',
    source: 'packages/prototypes/base/src/live-region/root.proto.ts',
    exportName: 'default',
    componentName: 'BaseLiveRegionRoot',
    surface: 'previewer-wc',
  },
  {
    id: 'shadcn-style-scope',
    source: 'packages/prototypes/shadcn/src/style-scope/scope04.proto.ts',
    exportName: 'default',
    componentName: 'ShadcnStyleScope',
    surface: 'compiled-interactive-ready',
  },

  // Multi-part families
  {
    id: 'base-switch-thumb',
    source: 'packages/prototypes/base/src/switch/thumb.proto.ts',
    exportName: 'default',
    componentName: 'BaseSwitchThumb',
    surface: 'compiled-interactive-ready',
  },
  {
    id: 'duostrap-switch-thumb',
    source: 'packages/prototypes/duostrap/src/switch/thumb.proto.ts',
    exportName: 'default',
    componentName: 'DuostrapSwitchThumb',
    surface: 'compiled-interactive-ready',
  },
  {
    id: 'liquid-glass-switch-thumb',
    source: 'packages/prototypes/liquid-glass/src/switch/thumb.proto.ts',
    exportName: 'default',
    componentName: 'LiquidGlassSwitchThumb',
    surface: 'compiled-interactive-ready',
  },
  {
    id: 'base-collapsible-root',
    source: 'packages/prototypes/base/src/collapsible/root.proto.ts',
    exportName: 'default',
    componentName: 'BaseCollapsibleRoot',
    surface: 'compiled-interactive-ready',
  },
  {
    id: 'base-collapsible-trigger',
    source: 'packages/prototypes/base/src/collapsible/trigger.proto.ts',
    exportName: 'default',
    componentName: 'BaseCollapsibleTrigger',
    surface: 'compiled-interactive-ready',
  },
  {
    id: 'shadcn-collapsible-root',
    source: 'packages/prototypes/shadcn/src/collapsible/root.proto.ts',
    exportName: 'default',
    componentName: 'ShadcnCollapsibleRoot',
    surface: 'compiled-interactive-ready',
  },
  {
    id: 'shadcn-collapsible-trigger',
    source: 'packages/prototypes/shadcn/src/collapsible/trigger.proto.ts',
    exportName: 'default',
    componentName: 'ShadcnCollapsibleTrigger',
    surface: 'compiled-interactive-ready',
  },
  {
    id: 'brutalist-collapsible-root',
    source: 'packages/prototypes/brutalist/src/collapsible/root.proto.ts',
    exportName: 'default',
    componentName: 'BrutalistCollapsibleRoot',
    surface: 'compiled-interactive-ready',
  },
  {
    id: 'brutalist-collapsible-trigger',
    source: 'packages/prototypes/brutalist/src/collapsible/trigger.proto.ts',
    exportName: 'default',
    componentName: 'BrutalistCollapsibleTrigger',
    surface: 'compiled-interactive-ready',
  },
  {
    id: 'duostrap-collapsible-root',
    source: 'packages/prototypes/duostrap/src/collapsible/root.proto.ts',
    exportName: 'default',
    componentName: 'DuostrapCollapsibleRoot',
    surface: 'compiled-interactive-ready',
  },
  {
    id: 'duostrap-collapsible-trigger',
    source: 'packages/prototypes/duostrap/src/collapsible/trigger.proto.ts',
    exportName: 'default',
    componentName: 'DuostrapCollapsibleTrigger',
    surface: 'compiled-interactive-ready',
  },
  {
    id: 'liquid-glass-collapsible-root',
    source: 'packages/prototypes/liquid-glass/src/collapsible/root.proto.ts',
    exportName: 'default',
    componentName: 'LiquidGlassCollapsibleRoot',
    surface: 'compiled-interactive-ready',
  },
  {
    id: 'liquid-glass-collapsible-trigger',
    source: 'packages/prototypes/liquid-glass/src/collapsible/trigger.proto.ts',
    exportName: 'default',
    componentName: 'LiquidGlassCollapsibleTrigger',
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
    id: 'shadcn-tabs-root',
    source: 'packages/prototypes/shadcn/src/tabs/root.proto.ts',
    exportName: 'default',
    componentName: 'ShadcnTabsRoot',
    surface: 'compiled-interactive-ready',
  },
  {
    id: 'shadcn-checkbox-root',
    source: 'packages/prototypes/shadcn/src/checkbox/root.proto.ts',
    exportName: 'default',
    componentName: 'ShadcnCheckboxRoot',
    surface: 'compiled-interactive-ready',
  },
  {
    id: 'brutalist-checkbox-root',
    source: 'packages/prototypes/brutalist/src/checkbox/root.proto.ts',
    exportName: 'default',
    componentName: 'BrutalistCheckboxRoot',
    surface: 'compiled-interactive-ready',
  },
  {
    id: 'duostrap-checkbox-root',
    source: 'packages/prototypes/duostrap/src/checkbox/root.proto.ts',
    exportName: 'default',
    componentName: 'DuostrapCheckboxRoot',
    surface: 'compiled-interactive-ready',
  },
  {
    id: 'shadcn-label-root',
    source: 'packages/prototypes/shadcn/src/label/root.proto.ts',
    exportName: 'default',
    componentName: 'ShadcnLabelRoot',
    surface: 'compiled-interactive-ready',
  },
  {
    id: 'shadcn-tabs-indicator',
    source: 'packages/prototypes/shadcn/src/tabs/indicator.proto.ts',
    exportName: 'default',
    componentName: 'ShadcnTabsIndicator',
    surface: 'compiled-interactive-ready',
  },
  {
    id: 'brutalist-tabs-root',
    source: 'packages/prototypes/brutalist/src/tabs/root.proto.ts',
    exportName: 'default',
    componentName: 'BrutalistTabsRoot',
    surface: 'compiled-interactive-ready',
  },
  {
    id: 'duostrap-tabs-root',
    source: 'packages/prototypes/duostrap/src/tabs/root.proto.ts',
    exportName: 'default',
    componentName: 'DuostrapTabsRoot',
    surface: 'compiled-interactive-ready',
  },
  {
    id: 'duostrap-tabs-indicator',
    source: 'packages/prototypes/duostrap/src/tabs/indicator.proto.ts',
    exportName: 'default',
    componentName: 'DuostrapTabsIndicator',
    surface: 'compiled-interactive-ready',
  },
  {
    id: 'liquid-glass-tabs-root',
    source: 'packages/prototypes/liquid-glass/src/tabs/root.proto.ts',
    exportName: 'default',
    componentName: 'LiquidGlassTabsRoot',
    surface: 'compiled-interactive-ready',
  },
  {
    id: 'liquid-glass-tabs-list',
    source: 'packages/prototypes/liquid-glass/src/tabs/list.proto.ts',
    exportName: 'default',
    componentName: 'LiquidGlassTabsList',
    surface: 'compiled-interactive-ready',
  },
  {
    id: 'liquid-glass-tabs-trigger',
    source: 'packages/prototypes/liquid-glass/src/tabs/trigger.proto.ts',
    exportName: 'default',
    componentName: 'LiquidGlassTabsTrigger',
    surface: 'compiled-interactive-ready',
  },
  {
    id: 'liquid-glass-tabs-indicator',
    source: 'packages/prototypes/liquid-glass/src/tabs/indicator.proto.ts',
    exportName: 'default',
    componentName: 'LiquidGlassTabsIndicator',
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
  {
    id: 'shadcn-scroll-area-root',
    source: 'packages/prototypes/shadcn/src/scroll-area/root.proto.ts',
    exportName: 'default',
    componentName: 'ShadcnScrollAreaRoot',
    surface: 'compiled-interactive-ready',
  },
  {
    id: 'shadcn-scroll-area-scrollbar',
    source: 'packages/prototypes/shadcn/src/scroll-area/scrollbar.proto.ts',
    exportName: 'default',
    componentName: 'ShadcnScrollAreaScrollbar',
    surface: 'compiled-interactive-ready',
  },
  {
    id: 'shadcn-scroll-area-thumb',
    source: 'packages/prototypes/shadcn/src/scroll-area/thumb.proto.ts',
    exportName: 'default',
    componentName: 'ShadcnScrollAreaThumb',
    surface: 'compiled-interactive-ready',
  },
  {
    id: 'brutalist-scroll-area-root',
    source: 'packages/prototypes/brutalist/src/scroll-area/root.proto.ts',
    exportName: 'default',
    componentName: 'BrutalistScrollAreaRoot',
    surface: 'compiled-interactive-ready',
  },
  {
    id: 'brutalist-scroll-area-scrollbar',
    source: 'packages/prototypes/brutalist/src/scroll-area/scrollbar.proto.ts',
    exportName: 'default',
    componentName: 'BrutalistScrollAreaScrollbar',
    surface: 'compiled-interactive-ready',
  },
  {
    id: 'brutalist-scroll-area-thumb',
    source: 'packages/prototypes/brutalist/src/scroll-area/thumb.proto.ts',
    exportName: 'default',
    componentName: 'BrutalistScrollAreaThumb',
    surface: 'compiled-interactive-ready',
  },
  {
    id: 'duostrap-scroll-area-root',
    source: 'packages/prototypes/duostrap/src/scroll-area/root.proto.ts',
    exportName: 'default',
    componentName: 'DuostrapScrollAreaRoot',
    surface: 'compiled-interactive-ready',
  },
  {
    id: 'duostrap-scroll-area-scrollbar',
    source: 'packages/prototypes/duostrap/src/scroll-area/scrollbar.proto.ts',
    exportName: 'default',
    componentName: 'DuostrapScrollAreaScrollbar',
    surface: 'compiled-interactive-ready',
  },
  {
    id: 'duostrap-scroll-area-thumb',
    source: 'packages/prototypes/duostrap/src/scroll-area/thumb.proto.ts',
    exportName: 'default',
    componentName: 'DuostrapScrollAreaThumb',
    surface: 'compiled-interactive-ready',
  },
  {
    id: 'liquid-glass-scroll-area-root',
    source: 'packages/prototypes/liquid-glass/src/scroll-area/root.proto.ts',
    exportName: 'default',
    componentName: 'LiquidGlassScrollAreaRoot',
    surface: 'compiled-interactive-ready',
  },
  {
    id: 'liquid-glass-scroll-area-scrollbar',
    source: 'packages/prototypes/liquid-glass/src/scroll-area/scrollbar.proto.ts',
    exportName: 'default',
    componentName: 'LiquidGlassScrollAreaScrollbar',
    surface: 'compiled-interactive-ready',
  },
  {
    id: 'liquid-glass-scroll-area-thumb',
    source: 'packages/prototypes/liquid-glass/src/scroll-area/thumb.proto.ts',
    exportName: 'default',
    componentName: 'LiquidGlassScrollAreaThumb',
    surface: 'compiled-interactive-ready',
  },
  ...[
    // Progress and Meter parts
    ['base-progress-label', 'base/src/progress/label.proto.ts', 'BaseProgressLabel'],
    ['base-progress-track', 'base/src/progress/track.proto.ts', 'BaseProgressTrack'],
    ['base-progress-indicator', 'base/src/progress/indicator.proto.ts', 'BaseProgressIndicator'],
    ['base-progress-value', 'base/src/progress/value.proto.ts', 'BaseProgressValue'],
    ['shadcn-progress-label', 'shadcn/src/progress/label.proto.ts', 'ShadcnProgressLabel'],
    ['shadcn-progress-track', 'shadcn/src/progress/track.proto.ts', 'ShadcnProgressTrack'],
    ['shadcn-progress-value', 'shadcn/src/progress/value.proto.ts', 'ShadcnProgressValue'],
    [
      'liquid-glass-progress-label',
      'liquid-glass/src/progress/label.proto.ts',
      'LiquidGlassProgressLabel',
    ],
    [
      'liquid-glass-progress-track',
      'liquid-glass/src/progress/track.proto.ts',
      'LiquidGlassProgressTrack',
    ],
    [
      'liquid-glass-progress-value',
      'liquid-glass/src/progress/value.proto.ts',
      'LiquidGlassProgressValue',
    ],
    ['brutalist-progress-label', 'brutalist/src/progress/label.proto.ts', 'BrutalistProgressLabel'],
    ['brutalist-progress-track', 'brutalist/src/progress/track.proto.ts', 'BrutalistProgressTrack'],
    ['brutalist-progress-value', 'brutalist/src/progress/value.proto.ts', 'BrutalistProgressValue'],
    ['duostrap-progress-label', 'duostrap/src/progress/label.proto.ts', 'DuostrapProgressLabel'],
    ['duostrap-progress-track', 'duostrap/src/progress/track.proto.ts', 'DuostrapProgressTrack'],
    ['duostrap-progress-value', 'duostrap/src/progress/value.proto.ts', 'DuostrapProgressValue'],
    ['base-meter-label', 'base/src/meter/label.proto.ts', 'BaseMeterLabel'],
    ['base-meter-track', 'base/src/meter/track.proto.ts', 'BaseMeterTrack'],
    ['base-meter-indicator', 'base/src/meter/indicator.proto.ts', 'BaseMeterIndicator'],
    ['base-meter-value', 'base/src/meter/value.proto.ts', 'BaseMeterValue'],
    ['shadcn-meter-label', 'shadcn/src/meter/label.proto.ts', 'ShadcnMeterLabel'],
    ['shadcn-meter-track', 'shadcn/src/meter/track.proto.ts', 'ShadcnMeterTrack'],
    ['shadcn-meter-indicator', 'shadcn/src/meter/indicator.proto.ts', 'ShadcnMeterIndicator'],
    ['shadcn-meter-value', 'shadcn/src/meter/value.proto.ts', 'ShadcnMeterValue'],
    ['liquid-glass-meter-label', 'liquid-glass/src/meter/label.proto.ts', 'LiquidGlassMeterLabel'],
    ['liquid-glass-meter-track', 'liquid-glass/src/meter/track.proto.ts', 'LiquidGlassMeterTrack'],
    [
      'liquid-glass-meter-indicator',
      'liquid-glass/src/meter/indicator.proto.ts',
      'LiquidGlassMeterIndicator',
    ],
    ['liquid-glass-meter-value', 'liquid-glass/src/meter/value.proto.ts', 'LiquidGlassMeterValue'],
    ['brutalist-meter-label', 'brutalist/src/meter/label.proto.ts', 'BrutalistMeterLabel'],
    ['brutalist-meter-track', 'brutalist/src/meter/track.proto.ts', 'BrutalistMeterTrack'],
    [
      'brutalist-meter-indicator',
      'brutalist/src/meter/indicator.proto.ts',
      'BrutalistMeterIndicator',
    ],
    ['brutalist-meter-value', 'brutalist/src/meter/value.proto.ts', 'BrutalistMeterValue'],
    ['duostrap-meter-label', 'duostrap/src/meter/label.proto.ts', 'DuostrapMeterLabel'],
    ['duostrap-meter-track', 'duostrap/src/meter/track.proto.ts', 'DuostrapMeterTrack'],
    ['duostrap-meter-indicator', 'duostrap/src/meter/indicator.proto.ts', 'DuostrapMeterIndicator'],
    ['duostrap-meter-value', 'duostrap/src/meter/value.proto.ts', 'DuostrapMeterValue'],
  ].map(([id, relativeSource, componentName]) => ({
    id,
    source: `packages/prototypes/${relativeSource}`,
    exportName: 'default',
    componentName,
    surface: /** @type {const} */ ('compiled-interactive-ready'),
  })),
]);

const entries = new Map();
const names = new Set();
const exportsBySource = new Set();
for (const entry of [
  ...COMPILED_WC_ENTRIES,
  ...IR_ONLY_PROTOTYPE_ENTRIES,
  ...VIRTUAL_PREVIEW_ENTRIES,
]) {
  const binding = `${entry.source}#${entry.exportName}`;
  if (entries.has(entry.id) || names.has(entry.componentName) || exportsBySource.has(binding))
    throw new Error(`Duplicate website component ${entry.id} (${entry.componentName}, ${binding})`);
  entries.set(entry.id, entry);
  names.add(entry.componentName);
  exportsBySource.add(binding);
}

// All parts are planned together. A declaration used across libraries, such as
// the Base anatomy family, must have one identity across those libraries too.
// The Shadcn toolbar uses a single Adapter tree. Its authored Tabs parts
// remain in the compiler registry rather than the mixed preview's manual links.
const requiredLinks = Object.freeze(
  [
    ...linkedReadouts.map((entry) => entry.id),
    ...linkedResizable.map((entry) => entry.id),
    ...VIRTUAL_PREVIEW_ENTRIES.filter(isLiveVirtualPreviewWc).map((entry) => entry.id),
    ...FAMILIES.flatMap((family) => [`${family}-checkbox-root`, `${family}-checkbox-indicator`]),
    ...['base', 'brutalist', 'duostrap', 'liquid-glass'].flatMap((family) => [
      `${family}-tabs-root`,
      `${family}-tabs-list`,
      `${family}-tabs-trigger`,
      `${family}-tabs-content`,
      ...(family === 'brutalist' ? [] : [`${family}-tabs-indicator`]),
    ]),
    ...PREVIEW_LAYOUT_ENTRIES.map((entry) => entry.id),
    'shadcn-style-scope',
    'shadcn-button',
    'shadcn-toggle',
    'shadcn-image-root',
    'shadcn-input-shell-root',
    'shadcn-input-root',
    'shadcn-textarea-root',
    'shadcn-label-root',
    'shadcn-separator-root',
    ...['shadcn', 'brutalist'].flatMap((family) => [
      `${family}-card-root`,
      `${family}-card-header`,
      `${family}-card-content`,
      `${family}-card-footer`,
    ]),
  ].map((id) => {
    const entry = entries.get(id);
    if (!entry) throw new Error(`Unknown linked website component ${id}`);
    return entry;
  })
);

// 所有目标共用同一输入集合；有些声明只有一个使用方，允许目标就地生成。
export const COMPILER_PREVIEW_ENTRIES = Object.freeze([...entries.values()]);
export const REQUIRED_WC_LINKS = new Set(requiredLinks);
export const LINKED_WC_ENTRIES = Object.freeze(
  COMPILER_PREVIEW_ENTRIES.filter(
    (entry) =>
      REQUIRED_WC_LINKS.has(entry) ||
      VIRTUAL_PREVIEW_ENTRIES.includes(entry) ||
      !isPreviewEntry(entry)
  )
);
