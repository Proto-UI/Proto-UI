import { createCanonicalMotionPalette } from './canonical-motion-palette';
import { createPreviewMaterialSink } from './preview-material-provider';
import { AdaptToWebComponent, setElementProps } from '@proto.ui/adapter-web-component';
import type { Prototype } from '@proto.ui/core';
import {
  collectPrototypeIds,
  type DemoChild,
  type DemoNode,
  type DemoSurfaceStyle,
} from './demo-types';
import type { RuntimeId } from './runtimes/ids';
import { normalizeVueSurfaceStyle } from './renderers/shared';
import { getPreviewWcName } from './wc-name';
import { BaseAsyncRegionRoot } from '../../generated/compiled/wc/base-async-region-root';
import { BaseButton } from '../../generated/compiled/wc/base-button';
import { BaseCheckboxIndicator } from '../../generated/compiled/wc/base-checkbox-indicator';
import { BaseCheckboxRoot } from '../../generated/compiled/wc/base-checkbox-root';
import { BaseImageRoot } from '../../generated/compiled/wc/base-image-root';
import { BaseLabelRoot } from '../../generated/compiled/wc/base-label-root';
import { BaseSeparatorRoot } from '../../generated/compiled/wc/base-separator-root';
import { BaseSurfaceRoot } from '../../generated/compiled/wc/base-surface-root';
import { BaseTextRoot } from '../../generated/compiled/wc/base-text-root';
import { BaseToggle } from '../../generated/compiled/wc/base-toggle';
import { BrutalistAsyncRegionRoot } from '../../generated/compiled/wc/brutalist-async-region-root';
import { BrutalistBadgeRoot } from '../../generated/compiled/wc/brutalist-badge-root';
import { BrutalistButton } from '../../generated/compiled/wc/brutalist-button';
import { BrutalistCardContent } from '../../generated/compiled/wc/brutalist-card-content';
import { BrutalistCardFooter } from '../../generated/compiled/wc/brutalist-card-footer';
import { BrutalistCardHeader } from '../../generated/compiled/wc/brutalist-card-header';
import { BrutalistCardRoot } from '../../generated/compiled/wc/brutalist-card-root';
import { BrutalistCheckboxIndicator } from '../../generated/compiled/wc/brutalist-checkbox-indicator';
import { BrutalistCheckboxRoot } from '../../generated/compiled/wc/brutalist-checkbox-root';
import { BrutalistLabelRoot } from '../../generated/compiled/wc/brutalist-label-root';
import { BrutalistLiveRegionRoot } from '../../generated/compiled/wc/brutalist-live-region-root';
import { BrutalistSkeletonRoot } from '../../generated/compiled/wc/brutalist-skeleton-root';
import { BrutalistSpinnerRoot } from '../../generated/compiled/wc/brutalist-spinner-root';
import { BrutalistSurfaceRoot } from '../../generated/compiled/wc/brutalist-surface-root';
import { BrutalistTabsRoot } from '../../generated/compiled/wc/brutalist-tabs-root';
import { BrutalistTabsList } from '../../generated/compiled/wc/brutalist-tabs-list';
import { BrutalistTabsTrigger } from '../../generated/compiled/wc/brutalist-tabs-trigger';
import { BrutalistTabsContent } from 'virtual:proto-ui/wc/brutalist-tabs-content';
import { BrutalistTextRoot } from '../../generated/compiled/wc/brutalist-text-root';
import { BrutalistSeparatorRoot } from '../../generated/compiled/wc/brutalist-separator-root';
import { DuostrapButton } from '../../generated/compiled/wc/duostrap-button';
import { DuostrapCheckboxIndicator } from '../../generated/compiled/wc/duostrap-checkbox-indicator';
import { DuostrapCheckboxRoot } from '../../generated/compiled/wc/duostrap-checkbox-root';
import { DuostrapImageRoot } from '../../generated/compiled/wc/duostrap-image-root';
import { BaseLiveRegionRoot } from '../../generated/compiled/wc/base-live-region-root';
import { DuostrapTextRoot } from '../../generated/compiled/wc/duostrap-text-root';
import { DuostrapLiveRegionRoot } from '../../generated/compiled/wc/duostrap-live-region-root';
import { DuostrapSeparatorRoot } from '../../generated/compiled/wc/duostrap-separator-root';
import { BrutalistToggle } from '../../generated/compiled/wc/brutalist-toggle';
import { DuostrapAsyncRegionRoot } from '../../generated/compiled/wc/duostrap-async-region-root';
import { DuostrapLabelRoot } from '../../generated/compiled/wc/duostrap-label-root';
import { DuostrapSurfaceRoot } from '../../generated/compiled/wc/duostrap-surface-root';
import { DuostrapTabsRoot } from '../../generated/compiled/wc/duostrap-tabs-root';
import { DuostrapTabsList } from '../../generated/compiled/wc/duostrap-tabs-list';
import { DuostrapTabsTrigger } from '../../generated/compiled/wc/duostrap-tabs-trigger';
import { DuostrapTabsContent } from 'virtual:proto-ui/wc/duostrap-tabs-content';
import { DuostrapTabsIndicator } from '../../generated/compiled/wc/duostrap-tabs-indicator';
import { DuostrapToggle } from '../../generated/compiled/wc/duostrap-toggle';
import { LiquidGlassAsyncRegionRoot } from '../../generated/compiled/wc/liquid-glass-async-region-root';
import { LiquidGlassButton } from '../../generated/compiled/wc/liquid-glass-button';
import { LiquidGlassToggle } from '../../generated/compiled/wc/liquid-glass-toggle';
import { LiquidGlassLabelRoot } from '../../generated/compiled/wc/liquid-glass-label-root';
import { LiquidGlassLiveRegionRoot } from '../../generated/compiled/wc/liquid-glass-live-region-root';
import { LiquidGlassTextRoot } from '../../generated/compiled/wc/liquid-glass-text-root';
import { LiquidGlassSeparatorRoot } from '../../generated/compiled/wc/liquid-glass-separator-root';
import { LiquidGlassImageRoot } from '../../generated/compiled/wc/liquid-glass-image-root';
import { ShadcnAsyncRegionRoot } from '../../generated/compiled/wc/shadcn-async-region-root';
import { ShadcnButton } from '../../generated/compiled/wc/shadcn-button';
import { ShadcnCardContent } from '../../generated/compiled/wc/shadcn-card-content';
import { ShadcnCardFooter } from '../../generated/compiled/wc/shadcn-card-footer';
import { ShadcnCardHeader } from '../../generated/compiled/wc/shadcn-card-header';
import { ShadcnCardRoot } from '../../generated/compiled/wc/shadcn-card-root';
import { ShadcnCheckboxIndicator } from '../../generated/compiled/wc/shadcn-checkbox-indicator';
import { ShadcnCheckboxRoot } from '../../generated/compiled/wc/shadcn-checkbox-root';
import { ShadcnLabelRoot } from '../../generated/compiled/wc/shadcn-label-root';
import { ShadcnStyleScope } from '../../generated/compiled/wc/shadcn-style-scope';
import { ShadcnSurfaceRoot } from '../../generated/compiled/wc/shadcn-surface-root';
import { ShadcnTextRoot } from '../../generated/compiled/wc/shadcn-text-root';
import { ShadcnLiveRegionRoot } from '../../generated/compiled/wc/shadcn-live-region-root';
import { ShadcnInputShellRoot } from '../../generated/compiled/wc/shadcn-input-shell-root';
import { ShadcnImageRoot } from '../../generated/compiled/wc/shadcn-image-root';
import { ShadcnSeparatorRoot } from '../../generated/compiled/wc/shadcn-separator-root';
import { ShadcnToggle } from '../../generated/compiled/wc/shadcn-toggle';
import { LucideArchiveIcon } from '../../generated/compiled/wc/lucide-archive-icon';
import { LucideArrowDownIcon } from '../../generated/compiled/wc/lucide-arrow-down-icon';
import { LucideArrowLeftIcon } from '../../generated/compiled/wc/lucide-arrow-left-icon';
import { LucideArrowRightIcon } from '../../generated/compiled/wc/lucide-arrow-right-icon';
import { LucideArrowUpIcon } from '../../generated/compiled/wc/lucide-arrow-up-icon';
import { LucideBoldIcon } from '../../generated/compiled/wc/lucide-bold-icon';
import { LucideCalendarIcon } from '../../generated/compiled/wc/lucide-calendar-icon';
import { LucideChartBarIcon } from '../../generated/compiled/wc/lucide-chart-bar-icon';
import { LucideCheckIcon } from '../../generated/compiled/wc/lucide-check-icon';
import { LucideChevronDownIcon } from '../../generated/compiled/wc/lucide-chevron-down-icon';
import { LucideChevronLeftIcon } from '../../generated/compiled/wc/lucide-chevron-left-icon';
import { LucideChevronRightIcon } from '../../generated/compiled/wc/lucide-chevron-right-icon';
import { LucideChevronUpIcon } from '../../generated/compiled/wc/lucide-chevron-up-icon';
import { LucideCircleAlertIcon } from '../../generated/compiled/wc/lucide-circle-alert-icon';
import { LucideCircleCheckIcon } from '../../generated/compiled/wc/lucide-circle-check-icon';
import { LucideCircleDotIcon } from '../../generated/compiled/wc/lucide-circle-dot-icon';
import { LucideCircleIcon } from '../../generated/compiled/wc/lucide-circle-icon';
import { LucideCopyIcon } from '../../generated/compiled/wc/lucide-copy-icon';
import { LucideEllipsisIcon } from '../../generated/compiled/wc/lucide-ellipsis-icon';
import { LucideExternalLinkIcon } from '../../generated/compiled/wc/lucide-external-link-icon';
import { LucideItalicIcon } from '../../generated/compiled/wc/lucide-italic-icon';
import { LucideLayoutGridIcon } from '../../generated/compiled/wc/lucide-layout-grid-icon';
import { LucideListIcon } from '../../generated/compiled/wc/lucide-list-icon';
import { LucideLoaderCircleIcon } from '../../generated/compiled/wc/lucide-loader-circle-icon';
import { LucideMinusIcon } from '../../generated/compiled/wc/lucide-minus-icon';
import { LucidePencilIcon } from '../../generated/compiled/wc/lucide-pencil-icon';
import { LucidePlusIcon } from '../../generated/compiled/wc/lucide-plus-icon';
import { LucideScissorsIcon } from '../../generated/compiled/wc/lucide-scissors-icon';
import { LucideSearchIcon } from '../../generated/compiled/wc/lucide-search-icon';
import { LucideShareIcon } from '../../generated/compiled/wc/lucide-share-icon';
import { LucideStarIcon } from '../../generated/compiled/wc/lucide-star-icon';
import { LucideStrikethroughIcon } from '../../generated/compiled/wc/lucide-strikethrough-icon';
import { LucideTrashIcon } from '../../generated/compiled/wc/lucide-trash-icon';
import { LucideUnderlineIcon } from '../../generated/compiled/wc/lucide-underline-icon';
import { LucideXIcon } from '../../generated/compiled/wc/lucide-x-icon';

const LUCIDE_ICON_PROP_KEYS = ['size', 'strokeWidth', 'stroke', 'fill'] as const;
const BUTTON_KEYS = ['disabled', 'styleProjection'] as const;
const STYLED_BUTTON_KEYS = [...BUTTON_KEYS, 'variant', 'size', 'wrap'] as const;
const BASE_TOGGLE_PROP_KEYS = [...BUTTON_KEYS, 'active', 'defaultActive'] as const;
const CHECKBOX_KEYS = [
  ...BUTTON_KEYS,
  'checked',
  'defaultChecked',
  'indeterminate',
  'defaultIndeterminate',
  'readOnly',
  'required',
] as const;
const BASE_ASYNC_REGION_PROP_KEYS = ['busy'] as const;
const BASE_SURFACE_PROP_KEYS = [
  'variant',
  'radius',
  'border',
  'elevation',
  'transitionState',
  'fade',
  'hovered',
  'focusVisible',
  'pressed',
  'current',
] as const;
const BRUTALIST_TOGGLE_PROP_KEYS = [...BASE_TOGGLE_PROP_KEYS, 'variant', 'size'] as const;
const DUOSTRAP_TOGGLE_PROP_KEYS = [...BASE_TOGGLE_PROP_KEYS, 'variant', 'size'] as const;
const SHADCN_TOGGLE_PROP_KEYS = [
  ...BASE_TOGGLE_PROP_KEYS,
  'variant',
  'size',
  'styleProfile',
] as const;
const SHADCN_SURFACE_PROP_KEYS = [...BASE_SURFACE_PROP_KEYS, 'actionProfile'] as const;
const DUOSTRAP_SURFACE_PROP_KEYS = [
  ...BASE_SURFACE_PROP_KEYS,
  'actionProfile',
  'colorContext',
] as const;
const TEXT_PROP_KEYS = [
  'size',
  'tone',
  'weight',
  'font',
  'leading',
  'tracking',
  'emphasis',
  'decoration',
] as const;
const SHADCN_TEXT_PROP_KEYS = [...TEXT_PROP_KEYS, 'actionProfile'] as const;
const LIVE_REGION_PROP_KEYS = ['politeness', 'atomic'] as const;
const BASE_LABEL_PROP_KEYS = ['naming', 'activation', 'selection'] as const;
const LIQUID_GLASS_LABEL_PROP_KEYS = [...BASE_LABEL_PROP_KEYS, 'tone'] as const;
const SEPARATOR_PROP_KEYS = ['orientation', 'decorative'] as const;
const SHADCN_SEPARATOR_PROP_KEYS = [...SEPARATOR_PROP_KEYS, 'styleProfile'] as const;
const IMAGE_PROP_KEYS = ['source', 'a11yMode', 'alternativeText', 'fit'] as const;
const DUOSTRAP_IMAGE_PROP_KEYS = ['appearance', ...IMAGE_PROP_KEYS] as const;
const LIQUID_GLASS_IMAGE_PROP_KEYS = ['radius', ...IMAGE_PROP_KEYS] as const;
const SHADCN_IMAGE_PROP_KEYS = ['radius', ...IMAGE_PROP_KEYS, 'styleProfile'] as const;
const SHADCN_INPUT_SHELL_PROP_KEYS = [
  'styleProfile',
  'focusVisible',
  'disabled',
  'invalid',
  'focusIndicator',
] as const;
const BADGE_PROP_KEYS = ['tone'] as const;
const CARD_ROOT_PROP_KEYS = ['size'] as const;
const CARD_DIVIDER_PROP_KEYS = ['divider'] as const;
const SHADCN_CARD_DIVIDER_PROP_KEYS = ['divider', 'styleProfile'] as const;
const SHADCN_CARD_CONTENT_PROP_KEYS = ['styleProfile'] as const;
const SPINNER_PROP_KEYS = ['size'] as const;
const EMPTY_PROP_KEYS = [] as const;
const BUTTON_FACTS = ['disabled', 'hovered', 'focused', 'focusVisible', 'pressed'] as const;
const BUTTON_PUBLIC = {
  supportsAssociations: true,
  exposeReadKeys: BUTTON_FACTS,
  exposeMethods: ['focusSelf'],
} as const;
const TOGGLE_PUBLIC = { ...BUTTON_PUBLIC, exposeReadKeys: [...BUTTON_FACTS, 'active'] } as const;
const CHECKBOX_PUBLIC = {
  supportsAssociations: true,
  exposeReadKeys: [...BUTTON_FACTS, 'checked', 'indeterminate', 'readOnly', 'required'],
  exposeMethods: ['focusSelf', 'resetValue'],
} as const;
const INDICATOR_PUBLIC = {
  exposeReadKeys: ['checked', 'indeterminate'],
  exposeMethods: ['isChecked', 'isIndeterminate'],
} as const;
const TABS_ROOT_KEYS = [
  'value',
  'defaultValue',
  'orientation',
  'activationMode',
  'styleProjection',
] as const;
const TABS_ROOT_PUBLIC = {
  exposeReadKeys: ['value', 'activeValue', 'orientation', 'activationMode'],
  exposeMethods: ['requestValue', 'setActiveValue', 'validateSelection'],
} as const;
const TABS_LIST_KEYS = [
  'appearance',
  'variant',
  'orientation',
  'loop',
  'a11yLabel',
  'styleProjection',
] as const;
const TABS_LIST_PUBLIC = {
  exposeReadKeys: ['orientation', 'a11yLabel'],
  exposeMethods: ['focusFirst', 'focusLast', 'focusNext', 'focusPrev', 'focusSelected'],
} as const;
const TABS_TRIGGER_KEYS = ['value', 'disabled', 'appearance', 'styleProjection'] as const;
const TABS_TRIGGER_PUBLIC = {
  exposeReadKeys: [
    'value',
    'disabled',
    'selected',
    'focused',
    'hovered',
    'pressed',
    'focusVisible',
  ],
  exposeMethods: ['activate', 'focusSelf'],
} as const;
const TABS_CONTENT_KEYS = ['value', 'keepMounted', 'styleProjection'] as const;
// Presence owns an inner panel. Its outer element must not leave a flex item
// behind when the panel detaches or stays mounted with its hidden style.
const TABS_CONTENT_PUBLIC = {
  defaultDisplay: 'contents',
  exposeReadKeys: ['value', 'current', 'hidden'],
} as const;

type CompiledWcRegistration = {
  readonly ctor: CustomElementConstructor;
  readonly propKeys: readonly string[];
  /** Only for an element that draws its root as a child, and so has no display of its own. */
  readonly defaultDisplay?: 'block' | 'inline-block' | 'contents';
  readonly supportsAssociations?: boolean;
  readonly exposeReadKeys?: readonly string[];
  readonly exposeMethods?: readonly string[];
};

// Check the site-facing whitelist against the actual generated constructor. Host
// channels such as instanceAssociations are supplied by the owning demo only.
function product<T extends HTMLElement & { setProps(props: never): void }>(
  ctor: new () => T,
  propKeys: readonly (keyof Parameters<NoInfer<T>['setProps']>[0] & string)[],
  surface?: {
    defaultDisplay?: CompiledWcRegistration['defaultDisplay'];
    supportsAssociations?: 'instanceAssociations' extends keyof Parameters<
      NoInfer<T>['setProps']
    >[0]
      ? boolean
      : never;
    exposeReadKeys?: readonly (keyof NoInfer<T> & string)[];
    exposeMethods?: readonly (keyof NoInfer<T> & string)[];
  }
): CompiledWcRegistration {
  return { ctor, propKeys, ...surface };
}

const iconEntry = (ctor: CustomElementConstructor): CompiledWcRegistration => ({
  ctor,
  propKeys: LUCIDE_ICON_PROP_KEYS,
  defaultDisplay: 'block',
});

/**
 * Compiler-generated native Web Components dogfooded directly in apps/www
 * instead of executing through @proto.ui/adapter-web-component + @proto.ui/runtime.
 */
const COMPILED_PREVIEW_WC: Readonly<Record<string, CompiledWcRegistration>> = {
  'base-button': product(BaseButton, BUTTON_KEYS, BUTTON_PUBLIC),
  'shadcn-button': product(ShadcnButton, [...STYLED_BUTTON_KEYS, 'styleProfile'], BUTTON_PUBLIC),
  'brutalist-button': product(BrutalistButton, [...STYLED_BUTTON_KEYS, 'color'], BUTTON_PUBLIC),
  'duostrap-button': product(
    DuostrapButton,
    [...STYLED_BUTTON_KEYS, 'colorContext'],
    BUTTON_PUBLIC
  ),
  'liquid-glass-button': product(
    LiquidGlassButton,
    [...STYLED_BUTTON_KEYS, 'material'],
    BUTTON_PUBLIC
  ),
  'base-toggle': product(BaseToggle, BASE_TOGGLE_PROP_KEYS, TOGGLE_PUBLIC),
  'shadcn-toggle': product(ShadcnToggle, SHADCN_TOGGLE_PROP_KEYS, TOGGLE_PUBLIC),
  'brutalist-toggle': product(BrutalistToggle, BRUTALIST_TOGGLE_PROP_KEYS, TOGGLE_PUBLIC),
  'duostrap-toggle': product(DuostrapToggle, DUOSTRAP_TOGGLE_PROP_KEYS, TOGGLE_PUBLIC),
  'liquid-glass-toggle': product(
    LiquidGlassToggle,
    [...BASE_TOGGLE_PROP_KEYS, 'material', 'size'],
    TOGGLE_PUBLIC
  ),

  // Both parts are emitted with the same Context and anatomy declarations.
  'base-checkbox-root': product(BaseCheckboxRoot, CHECKBOX_KEYS, CHECKBOX_PUBLIC),
  'base-checkbox-indicator': product(BaseCheckboxIndicator, ['styleProjection'], INDICATOR_PUBLIC),
  'shadcn-checkbox-root': product(
    ShadcnCheckboxRoot,
    [...CHECKBOX_KEYS, 'styleProfile'],
    CHECKBOX_PUBLIC
  ),
  'shadcn-checkbox-indicator': product(
    ShadcnCheckboxIndicator,
    ['styleProjection'],
    INDICATOR_PUBLIC
  ),
  'brutalist-checkbox-root': product(BrutalistCheckboxRoot, CHECKBOX_KEYS, CHECKBOX_PUBLIC),
  'brutalist-checkbox-indicator': product(
    BrutalistCheckboxIndicator,
    ['styleProjection'],
    INDICATOR_PUBLIC
  ),
  'duostrap-checkbox-root': product(DuostrapCheckboxRoot, CHECKBOX_KEYS, CHECKBOX_PUBLIC),
  'duostrap-checkbox-indicator': product(
    DuostrapCheckboxIndicator,
    ['styleProjection'],
    INDICATOR_PUBLIC
  ),

  'brutalist-tabs-root': product(BrutalistTabsRoot, TABS_ROOT_KEYS, TABS_ROOT_PUBLIC),
  'brutalist-tabs-list': product(BrutalistTabsList, TABS_LIST_KEYS, TABS_LIST_PUBLIC),
  'brutalist-tabs-trigger': product(BrutalistTabsTrigger, TABS_TRIGGER_KEYS, TABS_TRIGGER_PUBLIC),
  'brutalist-tabs-content': product(BrutalistTabsContent, TABS_CONTENT_KEYS, TABS_CONTENT_PUBLIC),
  'duostrap-tabs-root': product(DuostrapTabsRoot, TABS_ROOT_KEYS, TABS_ROOT_PUBLIC),
  'duostrap-tabs-list': product(DuostrapTabsList, TABS_LIST_KEYS, TABS_LIST_PUBLIC),
  'duostrap-tabs-trigger': product(DuostrapTabsTrigger, TABS_TRIGGER_KEYS, TABS_TRIGGER_PUBLIC),
  'duostrap-tabs-content': product(DuostrapTabsContent, TABS_CONTENT_KEYS, TABS_CONTENT_PUBLIC),
  'duostrap-tabs-indicator': product(DuostrapTabsIndicator, ['styleProjection'], {
    exposeReadKeys: ['value', 'activeValue', 'orientation'],
  }),

  'base-async-region-root': {
    ctor: BaseAsyncRegionRoot,
    propKeys: BASE_ASYNC_REGION_PROP_KEYS,
    exposeReadKeys: ['busy'],
  },
  'base-surface-root': {
    ctor: BaseSurfaceRoot,
    propKeys: BASE_SURFACE_PROP_KEYS,
  },
  'base-text-root': {
    ctor: BaseTextRoot,
    propKeys: TEXT_PROP_KEYS,
  },
  'base-label-root': {
    ctor: BaseLabelRoot,
    propKeys: BASE_LABEL_PROP_KEYS,
    supportsAssociations: true,
  },
  'base-separator-root': {
    ctor: BaseSeparatorRoot,
    propKeys: SEPARATOR_PROP_KEYS,
    exposeReadKeys: ['orientation', 'decorative'],
  },
  'duostrap-image-root': {
    ctor: DuostrapImageRoot,
    propKeys: DUOSTRAP_IMAGE_PROP_KEYS,
    defaultDisplay: 'inline-block',
    exposeReadKeys: ['source', 'loadingStatus', 'fit'],
  },
  'base-live-region-root': {
    ctor: BaseLiveRegionRoot,
    propKeys: LIVE_REGION_PROP_KEYS,
  },
  'base-image-root': {
    ctor: BaseImageRoot,
    propKeys: IMAGE_PROP_KEYS,
    defaultDisplay: 'inline-block',
    exposeReadKeys: ['source', 'loadingStatus', 'fit'],
  },

  // Live styled surfaces & async-region roots (Slice 2A)
  'shadcn-surface-root': {
    ctor: ShadcnSurfaceRoot,
    propKeys: SHADCN_SURFACE_PROP_KEYS,
  },
  'brutalist-surface-root': {
    ctor: BrutalistSurfaceRoot,
    propKeys: BASE_SURFACE_PROP_KEYS,
  },
  'duostrap-surface-root': {
    ctor: DuostrapSurfaceRoot,
    propKeys: DUOSTRAP_SURFACE_PROP_KEYS,
  },
  'shadcn-async-region-root': {
    ctor: ShadcnAsyncRegionRoot,
    propKeys: BASE_ASYNC_REGION_PROP_KEYS,
    exposeReadKeys: ['busy'],
  },
  'brutalist-async-region-root': {
    ctor: BrutalistAsyncRegionRoot,
    propKeys: BASE_ASYNC_REGION_PROP_KEYS,
    exposeReadKeys: ['busy'],
  },
  'duostrap-async-region-root': {
    ctor: DuostrapAsyncRegionRoot,
    propKeys: BASE_ASYNC_REGION_PROP_KEYS,
    exposeReadKeys: ['busy'],
  },
  'liquid-glass-async-region-root': {
    ctor: LiquidGlassAsyncRegionRoot,
    propKeys: BASE_ASYNC_REGION_PROP_KEYS,
    exposeReadKeys: ['busy'],
  },

  // Live styled text, live-region & control label roots (Slice 1d & 2A)
  'brutalist-text-root': {
    ctor: BrutalistTextRoot,
    propKeys: TEXT_PROP_KEYS,
  },
  'shadcn-text-root': {
    ctor: ShadcnTextRoot,
    propKeys: SHADCN_TEXT_PROP_KEYS,
  },
  'duostrap-text-root': {
    ctor: DuostrapTextRoot,
    propKeys: TEXT_PROP_KEYS,
  },
  'liquid-glass-text-root': {
    ctor: LiquidGlassTextRoot,
    propKeys: TEXT_PROP_KEYS,
  },
  'shadcn-live-region-root': {
    ctor: ShadcnLiveRegionRoot,
    propKeys: LIVE_REGION_PROP_KEYS,
  },
  'duostrap-live-region-root': {
    ctor: DuostrapLiveRegionRoot,
    propKeys: LIVE_REGION_PROP_KEYS,
  },
  'shadcn-input-shell': product(ShadcnInputShellRoot, SHADCN_INPUT_SHELL_PROP_KEYS),
  'shadcn-style-scope': product(ShadcnStyleScope, ['styleProfile']),
  'shadcn-label-root': product(ShadcnLabelRoot, [...BASE_LABEL_PROP_KEYS, 'styleProfile'], {
    supportsAssociations: true,
  }),
  'shadcn-image-root': {
    ctor: ShadcnImageRoot,
    propKeys: SHADCN_IMAGE_PROP_KEYS,
    defaultDisplay: 'inline-block',
    exposeReadKeys: ['source', 'loadingStatus', 'fit'],
  },
  'brutalist-separator-root': {
    ctor: BrutalistSeparatorRoot,
    propKeys: SEPARATOR_PROP_KEYS,
    exposeReadKeys: ['orientation', 'decorative'],
  },
  'duostrap-separator-root': {
    ctor: DuostrapSeparatorRoot,
    propKeys: SEPARATOR_PROP_KEYS,
    exposeReadKeys: ['orientation', 'decorative'],
  },
  'liquid-glass-separator-root': {
    ctor: LiquidGlassSeparatorRoot,
    propKeys: SEPARATOR_PROP_KEYS,
    exposeReadKeys: ['orientation', 'decorative'],
  },
  'shadcn-separator-root': {
    ctor: ShadcnSeparatorRoot,
    propKeys: SHADCN_SEPARATOR_PROP_KEYS,
    exposeReadKeys: ['orientation', 'decorative'],
  },
  'liquid-glass-image-root': {
    ctor: LiquidGlassImageRoot,
    propKeys: LIQUID_GLASS_IMAGE_PROP_KEYS,
    defaultDisplay: 'inline-block',
    exposeReadKeys: ['source', 'loadingStatus', 'fit'],
  },
  'brutalist-live-region-root': {
    ctor: BrutalistLiveRegionRoot,
    propKeys: LIVE_REGION_PROP_KEYS,
  },
  'liquid-glass-live-region-root': {
    ctor: LiquidGlassLiveRegionRoot,
    propKeys: LIVE_REGION_PROP_KEYS,
  },
  'brutalist-label-root': {
    ctor: BrutalistLabelRoot,
    propKeys: BASE_LABEL_PROP_KEYS,
    supportsAssociations: true,
  },
  'duostrap-label-root': {
    ctor: DuostrapLabelRoot,
    propKeys: BASE_LABEL_PROP_KEYS,
    supportsAssociations: true,
  },
  'liquid-glass-label-root': {
    ctor: LiquidGlassLabelRoot,
    propKeys: LIQUID_GLASS_LABEL_PROP_KEYS,
    supportsAssociations: true,
  },

  // Live Brutalist Badge, Card (4/4), Skeleton, Spinner & Shadcn Card parts (Slice 2A)
  'brutalist-badge-root': {
    ctor: BrutalistBadgeRoot,
    propKeys: BADGE_PROP_KEYS,
  },
  'brutalist-card-root': {
    ctor: BrutalistCardRoot,
    propKeys: CARD_ROOT_PROP_KEYS,
  },
  'brutalist-card-header': {
    ctor: BrutalistCardHeader,
    propKeys: CARD_DIVIDER_PROP_KEYS,
  },
  'brutalist-card-content': {
    ctor: BrutalistCardContent,
    propKeys: EMPTY_PROP_KEYS,
  },
  'brutalist-card-footer': {
    ctor: BrutalistCardFooter,
    propKeys: CARD_DIVIDER_PROP_KEYS,
  },
  'brutalist-skeleton-root': {
    ctor: BrutalistSkeletonRoot,
    propKeys: EMPTY_PROP_KEYS,
  },
  'brutalist-spinner-root': {
    ctor: BrutalistSpinnerRoot,
    propKeys: SPINNER_PROP_KEYS,
  },
  'shadcn-card-root': product(ShadcnCardRoot, ['size', 'styleProfile']),
  'shadcn-card-header': {
    ctor: ShadcnCardHeader,
    propKeys: SHADCN_CARD_DIVIDER_PROP_KEYS,
  },
  'shadcn-card-content': {
    ctor: ShadcnCardContent,
    propKeys: SHADCN_CARD_CONTENT_PROP_KEYS,
  },
  'shadcn-card-footer': {
    ctor: ShadcnCardFooter,
    propKeys: SHADCN_CARD_DIVIDER_PROP_KEYS,
  },

  // Site-wide chrome command icons (Slice 1)
  'lucide-search-icon': iconEntry(LucideSearchIcon),
  'lucide-x-icon': iconEntry(LucideXIcon),
  'lucide-arrow-right-icon': iconEntry(LucideArrowRightIcon),
  'lucide-copy-icon': iconEntry(LucideCopyIcon),
  'lucide-loader-circle-icon': iconEntry(LucideLoaderCircleIcon),
  'lucide-check-icon': iconEntry(LucideCheckIcon),
  'lucide-circle-alert-icon': iconEntry(LucideCircleAlertIcon),
  'lucide-list-icon': iconEntry(LucideListIcon),

  // Demo Lucide icons (Slice 1b & 2C: 100% coverage of PrototypePreviewer icons)
  'lucide-archive-icon': iconEntry(LucideArchiveIcon),
  'lucide-arrow-down-icon': iconEntry(LucideArrowDownIcon),
  'lucide-arrow-left-icon': iconEntry(LucideArrowLeftIcon),
  'lucide-arrow-up-icon': iconEntry(LucideArrowUpIcon),
  'lucide-bold-icon': iconEntry(LucideBoldIcon),
  'lucide-calendar-icon': iconEntry(LucideCalendarIcon),
  'lucide-chart-bar-icon': iconEntry(LucideChartBarIcon),
  'lucide-chevron-down-icon': iconEntry(LucideChevronDownIcon),
  'lucide-chevron-left-icon': iconEntry(LucideChevronLeftIcon),
  'lucide-chevron-right-icon': iconEntry(LucideChevronRightIcon),
  'lucide-chevron-up-icon': iconEntry(LucideChevronUpIcon),
  'lucide-circle-check-icon': iconEntry(LucideCircleCheckIcon),
  'lucide-circle-dot-icon': iconEntry(LucideCircleDotIcon),
  'lucide-circle-icon': iconEntry(LucideCircleIcon),
  'lucide-ellipsis-icon': iconEntry(LucideEllipsisIcon),
  'lucide-external-link-icon': iconEntry(LucideExternalLinkIcon),
  'lucide-italic-icon': iconEntry(LucideItalicIcon),
  'lucide-layout-grid-icon': iconEntry(LucideLayoutGridIcon),
  'lucide-minus-icon': iconEntry(LucideMinusIcon),
  'lucide-pencil-icon': iconEntry(LucidePencilIcon),
  'lucide-plus-icon': iconEntry(LucidePlusIcon),
  'lucide-scissors-icon': iconEntry(LucideScissorsIcon),
  'lucide-share-icon': iconEntry(LucideShareIcon),
  'lucide-star-icon': iconEntry(LucideStarIcon),
  'lucide-strikethrough-icon': iconEntry(LucideStrikethroughIcon),
  'lucide-trash-icon': iconEntry(LucideTrashIcon),
  'lucide-underline-icon': iconEntry(LucideUnderlineIcon),
};

const DISPLAY_CLASS_RE =
  /^(?:block|inline-block|inline|flex|inline-flex|grid|inline-grid|contents|hidden|table|inline-table|flow-root)$/;

const appliedSurfaceClasses = new WeakMap<HTMLElement, string[]>();
const appliedSurfaceStyleKeys = new WeakMap<HTMLElement, string[]>();
const compiledExposes = new WeakMap<HTMLElement, Record<string, unknown>>();

export function isCompiledPreviewWc(prototypeId: string): boolean {
  return Object.hasOwn(COMPILED_PREVIEW_WC, prototypeId);
}

export function getCompiledPreviewWcCtor(
  prototypeId: string
): CustomElementConstructor | undefined {
  return COMPILED_PREVIEW_WC[prototypeId]?.ctor;
}

export function isShadcnPreviewProvider(id: string): boolean {
  return id === 'shadcn-style-scope' || id === 'shadcn-card-root' || id === 'shadcn-input-shell';
}

export type WcComposition = Readonly<{
  material: boolean;
  trigger?: boolean;
  adapterCheckbox?: boolean;
  compiledTabs?: boolean;
  commandInput?: boolean;
}>;

function isShadcnAdapter(id: string): boolean {
  return id.startsWith('shadcn-') && !isCompiledPreviewWc(id);
}

function hasAdapterConsumer(node: DemoChild): boolean {
  if (typeof node === 'string' || node.kind === 'text') return false;
  if (node.kind === 'proto' && isShadcnAdapter(node.prototypeId)) return true;
  if (node.kind === 'box' && node.dynamicChildren?.prototypeIds.some(isShadcnAdapter)) return true;
  return node.children?.some(hasAdapterConsumer) ?? false;
}

const tabsPart = /-tabs-(?:list|trigger|content|indicator)$/;

// The nearest Tabs root owns the entire anatomy, including parts inside layout
// boxes. A nested Tabs demo in a runtime panel starts its own independent group.
function hasForeignTabsPart(node: DemoChild, prefix: string): boolean {
  if (typeof node === 'string' || node.kind === 'text') return false;
  if (node.kind === 'proto') {
    const id = node.prototypeId;
    if (id.endsWith('-tabs-root')) return false;
    if (tabsPart.test(id) && (!id.startsWith(prefix) || !isCompiledPreviewWc(id))) return true;
  } else if (node.dynamicChildren?.prototypeIds.some((id) => tabsPart.test(id))) {
    // An open slot can change which parts share the current owner after mount.
    return true;
  }
  return node.children?.some((child) => hasForeignTabsPart(child, prefix)) ?? false;
}

/** Keep each end of a private Adapter protocol in the same composition. */
export function usesCompiledWc(
  node: Extract<DemoNode, { kind: 'proto' }>,
  scope: WcComposition
): boolean {
  const id = node.prototypeId;
  if (!isCompiledPreviewWc(id)) return false;
  if (id.endsWith('-tabs-root')) {
    const prefix = id.slice(0, -'root'.length);
    return !node.children?.some((child) => hasForeignTabsPart(child, prefix));
  }
  if (tabsPart.test(id)) return scope.compiledTabs === true;
  if (scope.material && (id === 'liquid-glass-button' || id === 'liquid-glass-toggle'))
    return false;
  if (scope.trigger && /-(button|toggle|checkbox-root)$/.test(id)) return false;
  if (scope.adapterCheckbox && id.endsWith('-checkbox-indicator')) return false;
  if (scope.commandInput && id === 'shadcn-input-shell') return false;
  return !isShadcnPreviewProvider(id) || !node.children?.some(hasAdapterConsumer);
}

export function wcChildComposition(
  node: Exclude<DemoNode, { kind: 'text' }>,
  scope: WcComposition,
  compiled: boolean
): WcComposition {
  if (node.kind === 'box') return node.materialStage ? { ...scope, material: true } : scope;
  const id = node.prototypeId;
  if (id.endsWith('-tabs-root')) return { ...scope, compiledTabs: compiled };
  // FieldCheckbox and CheckboxGroup use their own Adapter control as the root.
  // A real CheckboxRoot starts a new domain even inside another composition.
  if (id.endsWith('-checkbox-root')) return { ...scope, adapterCheckbox: !compiled };
  if (/-(field-checkbox|checkbox-group-(item|all))$/.test(id))
    return { ...scope, adapterCheckbox: true };
  if (id === 'shadcn-command-input-wrapper') return { ...scope, commandInput: true };
  if (/-(trigger|close|alert-dialog-action|alert-dialog-cancel|toast-action)$/.test(id))
    return { ...scope, trigger: true };
  return scope;
}

/** Framework samples still need all prototypes. WC needs definitions only for
 * the Adapter-owned members and open-ended dynamic composition declarations. */
export function previewPrototypeIds(root: DemoChild, runtime: RuntimeId): Set<string> {
  const ids = new Set<string>();
  if (runtime !== 'wc') {
    collectPrototypeIds(root, ids);
    return ids;
  }
  function visit(node: DemoChild, scope: WcComposition) {
    if (typeof node === 'string' || node.kind === 'text') return;
    const compiled = node.kind === 'proto' && usesCompiledWc(node, scope);
    if (node.kind === 'proto' && !compiled) ids.add(node.prototypeId);
    if (node.kind === 'box') {
      for (const id of node.dynamicChildren?.prototypeIds ?? []) ids.add(id);
    }
    if (!node.children?.length) return;
    const next = wcChildComposition(node, scope, compiled);
    for (const child of node.children) visit(child, next);
  }
  // The caller can claim or inherit a material scene after module acquisition.
  visit(root, { material: true });
  return ids;
}

// A composed Adapter trigger, material scene or Context provider and a standalone
// product may coexist in one document. The first mounted instance cannot select
// the implementation of later ones. Keep existing tags on mixed provider trees.
export function ensurePreviewAdapterRegistered(
  prototypeId: string,
  proto: Prototype<any, any>
): string {
  const separate = isCompiledPreviewWc(prototypeId) && !isShadcnPreviewProvider(prototypeId);
  const wcName = getPreviewWcName(separate ? `adapter-${prototypeId}` : prototypeId);
  if (!customElements.get(wcName)) {
    const Ctor = AdaptToWebComponent(proto, {
      register: false,
      createVisualSink: createPreviewMaterialSink,
      residentMotion: { palette: createCanonicalMotionPalette },
      registerAs: wcName,
    });
    customElements.define(wcName, Ctor);
  }
  return wcName;
}

export function ensurePreviewWcRegistered(
  prototypeId: string,
  proto?: Prototype<any, any>
): string {
  const ctor = getCompiledPreviewWcCtor(prototypeId);
  if (!ctor) {
    if (!proto)
      throw new Error(`[PrototypePreviewer] missing prototype definition for ${prototypeId}`);
    return ensurePreviewAdapterRegistered(prototypeId, proto);
  }
  const wcName = getPreviewWcName(
    isShadcnPreviewProvider(prototypeId) ? `compiled-${prototypeId}` : prototypeId
  );
  const registered = customElements.get(wcName);
  if (!registered) customElements.define(wcName, ctor);
  else if (registered !== ctor)
    throw new Error(`[PrototypePreviewer] conflicting WC registration for ${wcName}`);
  return wcName;
}

function setHostStyleProperty(element: HTMLElement, key: string, value: string): void {
  const important = /\s*!important\s*$/i;
  if (important.test(value)) {
    const property = key.startsWith('--')
      ? key
      : key === 'cssFloat'
        ? 'float'
        : key
            .replace(/^ms(?=[A-Z])/, '-ms')
            .replace(/[A-Z]/g, (letter) => '-' + letter.toLowerCase());
    element.style.setProperty(property, value.replace(important, ''), 'important');
  } else if (key.startsWith('--') || key.includes('-')) {
    element.style.setProperty(key, value);
  } else {
    (element.style as unknown as Record<string, string>)[key] = value;
  }
}

function clearHostStyleProperty(element: HTMLElement, key: string): void {
  if (key.startsWith('--') || key.includes('-')) {
    element.style.removeProperty(key);
  } else {
    (element.style as unknown as Record<string, string>)[key] = '';
  }
}

/**
 * Apply native JS properties and host surfaceClassName/surfaceStyle to a
 * compiler-generated Web Component instance.
 */
export function applyCompiledPreviewWcProps(
  element: HTMLElement,
  prototypeId: string,
  rawProps: Record<string, unknown>,
  surfaceProps: {
    surfaceClassName?: unknown;
    surfaceStyle?: unknown;
  },
  instanceAssociations?: unknown
): void {
  const entry = COMPILED_PREVIEW_WC[prototypeId];
  if (!entry) return;

  const target = element as unknown as Record<string, unknown>;
  const nextProps: Record<string, unknown> = {};
  for (const key of entry.propKeys) {
    if (Object.hasOwn(rawProps, key)) nextProps[key] = rawProps[key];
  }
  if (entry.supportsAssociations && instanceAssociations !== undefined) {
    nextProps.instanceAssociations = instanceAssociations;
  }
  if (typeof target.setProps === 'function') {
    (target.setProps as (props: Record<string, unknown>) => void)(nextProps);
  } else {
    for (const key of entry.propKeys) {
      target[key] = Object.hasOwn(rawProps, key) ? rawProps[key] : undefined;
    }
    if (entry.supportsAssociations) {
      target.instanceAssociations = instanceAssociations;
    }
  }

  const prevClasses = appliedSurfaceClasses.get(element) ?? [];
  const nextClasses = (
    typeof surfaceProps.surfaceClassName === 'string' ? surfaceProps.surfaceClassName : ''
  )
    .split(/\s+/)
    .map((token) => token.trim())
    .filter(Boolean);
  for (const token of prevClasses) {
    if (!nextClasses.includes(token)) element.classList.remove(token);
  }
  for (const token of nextClasses) {
    element.classList.add(token);
  }
  appliedSurfaceClasses.set(element, nextClasses);

  const hasExplicitDisplayClass = nextClasses.some((token) => {
    const base = token.includes(':') ? token.slice(token.lastIndexOf(':') + 1) : token;
    return DISPLAY_CLASS_RE.test(base);
  });

  const nextStyleEntries: Record<string, string> = surfaceProps.surfaceStyle
    ? normalizeVueSurfaceStyle(surfaceProps.surfaceStyle as DemoSurfaceStyle, element.ownerDocument)
    : {};
  if (
    entry.defaultDisplay &&
    !hasExplicitDisplayClass &&
    !Object.hasOwn(nextStyleEntries, 'display')
  ) {
    nextStyleEntries.display = entry.defaultDisplay;
  }

  const prevStyleKeys = appliedSurfaceStyleKeys.get(element) ?? [];
  for (const key of prevStyleKeys) {
    if (!Object.hasOwn(nextStyleEntries, key)) {
      clearHostStyleProperty(element, key);
    }
  }
  for (const [key, value] of Object.entries(nextStyleEntries)) {
    setHostStyleProperty(element, key, value);
  }
  appliedSurfaceStyleKeys.set(element, Object.keys(nextStyleEntries));
}

export function getCompiledPreviewWcExposes(
  element: HTMLElement,
  prototypeId: string
): Record<string, unknown> | undefined {
  const entry = COMPILED_PREVIEW_WC[prototypeId];
  if (!entry) return undefined;
  const existing = compiledExposes.get(element);
  if (existing) return existing;
  const target = element as unknown as Record<string, unknown>;
  const exposes: Record<string, unknown> = {};
  for (const key of entry.exposeReadKeys ?? []) {
    exposes[key] = { get: () => target[key] };
  }
  for (const method of entry.exposeMethods ?? []) {
    exposes[method] = (...args: unknown[]) => {
      const fn = target[method];
      return typeof fn === 'function' ? fn.apply(element, args) : undefined;
    };
  }
  compiledExposes.set(element, exposes);
  return exposes;
}

export function clearCompiledPreviewWcSurface(element: HTMLElement): void {
  appliedSurfaceClasses.delete(element);
  appliedSurfaceStyleKeys.delete(element);
}

/** Seed properties before this or another caller connects a projected host. */
export function seedPreviewWcProps(element: HTMLElement, props: Record<string, unknown>): void {
  setElementProps(element, props);
}
