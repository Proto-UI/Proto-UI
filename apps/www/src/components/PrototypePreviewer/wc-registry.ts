import { createCanonicalMotionPalette } from './canonical-motion-palette';
import { createPreviewMaterialSink } from './preview-material-provider';
import { AdaptToWebComponent, setElementProps } from '@proto.ui/adapter-web-component';
import type { Prototype } from '@proto.ui/core';
import { getPreviewWcName } from './wc-name';
import { BaseAsyncRegionRoot } from '../../generated/compiled/wc/base-async-region-root';
import { BaseImageRoot } from '../../generated/compiled/wc/base-image-root';
import { BaseLabelRoot } from '../../generated/compiled/wc/base-label-root';
import { BaseSeparatorRoot } from '../../generated/compiled/wc/base-separator-root';
import { BaseSurfaceRoot } from '../../generated/compiled/wc/base-surface-root';
import { BaseTextRoot } from '../../generated/compiled/wc/base-text-root';
import { BaseToggle } from '../../generated/compiled/wc/base-toggle';
import { BrutalistAsyncRegionRoot } from '../../generated/compiled/wc/brutalist-async-region-root';
import { BrutalistBadgeRoot } from '../../generated/compiled/wc/brutalist-badge-root';
import { BrutalistCardContent } from '../../generated/compiled/wc/brutalist-card-content';
import { BrutalistCardFooter } from '../../generated/compiled/wc/brutalist-card-footer';
import { BrutalistCardHeader } from '../../generated/compiled/wc/brutalist-card-header';
import { BrutalistCardRoot } from '../../generated/compiled/wc/brutalist-card-root';
import { BrutalistLabelRoot } from '../../generated/compiled/wc/brutalist-label-root';
import { BrutalistLiveRegionRoot } from '../../generated/compiled/wc/brutalist-live-region-root';
import { BrutalistSkeletonRoot } from '../../generated/compiled/wc/brutalist-skeleton-root';
import { BrutalistSpinnerRoot } from '../../generated/compiled/wc/brutalist-spinner-root';
import { BrutalistSurfaceRoot } from '../../generated/compiled/wc/brutalist-surface-root';
import { BrutalistTextRoot } from '../../generated/compiled/wc/brutalist-text-root';
import { BrutalistSeparatorRoot } from '../../generated/compiled/wc/brutalist-separator-root';
import { DuostrapImageRoot } from '../../generated/compiled/wc/duostrap-image-root';
import { BaseLiveRegionRoot } from '../../generated/compiled/wc/base-live-region-root';
import { DuostrapTextRoot } from '../../generated/compiled/wc/duostrap-text-root';
import { DuostrapLiveRegionRoot } from '../../generated/compiled/wc/duostrap-live-region-root';
import { DuostrapSeparatorRoot } from '../../generated/compiled/wc/duostrap-separator-root';
import { BrutalistToggle } from '../../generated/compiled/wc/brutalist-toggle';
import { DuostrapAsyncRegionRoot } from '../../generated/compiled/wc/duostrap-async-region-root';
import { DuostrapLabelRoot } from '../../generated/compiled/wc/duostrap-label-root';
import { DuostrapSurfaceRoot } from '../../generated/compiled/wc/duostrap-surface-root';
import { DuostrapToggle } from '../../generated/compiled/wc/duostrap-toggle';
import { LiquidGlassAsyncRegionRoot } from '../../generated/compiled/wc/liquid-glass-async-region-root';
import { LiquidGlassLabelRoot } from '../../generated/compiled/wc/liquid-glass-label-root';
import { LiquidGlassLiveRegionRoot } from '../../generated/compiled/wc/liquid-glass-live-region-root';
import { LiquidGlassTextRoot } from '../../generated/compiled/wc/liquid-glass-text-root';
import { LiquidGlassSeparatorRoot } from '../../generated/compiled/wc/liquid-glass-separator-root';
import { LiquidGlassImageRoot } from '../../generated/compiled/wc/liquid-glass-image-root';
import { ShadcnAsyncRegionRoot } from '../../generated/compiled/wc/shadcn-async-region-root';
import { ShadcnCardContent } from '../../generated/compiled/wc/shadcn-card-content';
import { ShadcnCardFooter } from '../../generated/compiled/wc/shadcn-card-footer';
import { ShadcnCardHeader } from '../../generated/compiled/wc/shadcn-card-header';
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
const BASE_TOGGLE_PROP_KEYS = ['active', 'defaultActive', 'disabled'] as const;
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
const TOGGLE_EXPOSE_READ_KEYS = [
  'active',
  'disabled',
  'hovered',
  'focused',
  'focusVisible',
  'pressed',
] as const;
const TOGGLE_EXPOSE_METHODS = ['focusSelf'] as const;

type CompiledWcRegistration = {
  readonly ctor: CustomElementConstructor;
  readonly propKeys: readonly string[];
  readonly defaultDisplay: 'block' | 'inline-block';
  readonly supportsAssociations?: boolean;
  readonly propagateFlexAppearance?: boolean;
  readonly exposeReadKeys?: readonly string[];
  readonly exposeMethods?: readonly string[];
};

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
  // Interactive stateful, passive & media Base prototypes (Slice 1b & 2A)
  'base-toggle': {
    ctor: BaseToggle,
    propKeys: BASE_TOGGLE_PROP_KEYS,
    defaultDisplay: 'inline-block',
    exposeReadKeys: TOGGLE_EXPOSE_READ_KEYS,
    exposeMethods: TOGGLE_EXPOSE_METHODS,
  },
  'base-async-region-root': {
    ctor: BaseAsyncRegionRoot,
    propKeys: BASE_ASYNC_REGION_PROP_KEYS,
    defaultDisplay: 'block',
    propagateFlexAppearance: true,
    exposeReadKeys: ['busy'],
  },
  'base-surface-root': {
    ctor: BaseSurfaceRoot,
    propKeys: BASE_SURFACE_PROP_KEYS,
    defaultDisplay: 'block',
  },
  'base-text-root': {
    ctor: BaseTextRoot,
    propKeys: TEXT_PROP_KEYS,
    defaultDisplay: 'inline-block',
  },
  'base-label-root': {
    ctor: BaseLabelRoot,
    propKeys: BASE_LABEL_PROP_KEYS,
    defaultDisplay: 'inline-block',
    supportsAssociations: true,
  },
  'base-separator-root': {
    ctor: BaseSeparatorRoot,
    propKeys: SEPARATOR_PROP_KEYS,
    defaultDisplay: 'block',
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
    defaultDisplay: 'block',
  },
  'base-image-root': {
    ctor: BaseImageRoot,
    propKeys: IMAGE_PROP_KEYS,
    defaultDisplay: 'inline-block',
    exposeReadKeys: ['source', 'loadingStatus', 'fit'],
  },

  // Live styled toggles across all 4 families (Slice 1c & 2A)
  'shadcn-toggle': {
    ctor: ShadcnToggle,
    propKeys: SHADCN_TOGGLE_PROP_KEYS,
    defaultDisplay: 'inline-block',
    exposeReadKeys: TOGGLE_EXPOSE_READ_KEYS,
    exposeMethods: TOGGLE_EXPOSE_METHODS,
  },
  'brutalist-toggle': {
    ctor: BrutalistToggle,
    propKeys: BRUTALIST_TOGGLE_PROP_KEYS,
    defaultDisplay: 'inline-block',
    exposeReadKeys: TOGGLE_EXPOSE_READ_KEYS,
    exposeMethods: TOGGLE_EXPOSE_METHODS,
  },
  'duostrap-toggle': {
    ctor: DuostrapToggle,
    propKeys: DUOSTRAP_TOGGLE_PROP_KEYS,
    defaultDisplay: 'inline-block',
    exposeReadKeys: TOGGLE_EXPOSE_READ_KEYS,
    exposeMethods: TOGGLE_EXPOSE_METHODS,
  },

  // Live styled surfaces & async-region roots (Slice 2A)
  'shadcn-surface-root': {
    ctor: ShadcnSurfaceRoot,
    propKeys: SHADCN_SURFACE_PROP_KEYS,
    defaultDisplay: 'block',
  },
  'brutalist-surface-root': {
    ctor: BrutalistSurfaceRoot,
    propKeys: BASE_SURFACE_PROP_KEYS,
    defaultDisplay: 'block',
  },
  'duostrap-surface-root': {
    ctor: DuostrapSurfaceRoot,
    propKeys: DUOSTRAP_SURFACE_PROP_KEYS,
    defaultDisplay: 'block',
  },
  'shadcn-async-region-root': {
    ctor: ShadcnAsyncRegionRoot,
    propKeys: BASE_ASYNC_REGION_PROP_KEYS,
    defaultDisplay: 'block',
    exposeReadKeys: ['busy'],
  },
  'brutalist-async-region-root': {
    ctor: BrutalistAsyncRegionRoot,
    propKeys: BASE_ASYNC_REGION_PROP_KEYS,
    defaultDisplay: 'block',
    exposeReadKeys: ['busy'],
  },
  'duostrap-async-region-root': {
    ctor: DuostrapAsyncRegionRoot,
    propKeys: BASE_ASYNC_REGION_PROP_KEYS,
    defaultDisplay: 'block',
    exposeReadKeys: ['busy'],
  },
  'liquid-glass-async-region-root': {
    ctor: LiquidGlassAsyncRegionRoot,
    propKeys: BASE_ASYNC_REGION_PROP_KEYS,
    defaultDisplay: 'block',
    exposeReadKeys: ['busy'],
  },

  // Live styled text, live-region & control label roots (Slice 1d & 2A)
  'brutalist-text-root': {
    ctor: BrutalistTextRoot,
    propKeys: TEXT_PROP_KEYS,
    defaultDisplay: 'inline-block',
  },
  'shadcn-text-root': {
    ctor: ShadcnTextRoot,
    propKeys: SHADCN_TEXT_PROP_KEYS,
    defaultDisplay: 'inline-block',
  },
  'duostrap-text-root': {
    ctor: DuostrapTextRoot,
    propKeys: TEXT_PROP_KEYS,
    defaultDisplay: 'inline-block',
  },
  'liquid-glass-text-root': {
    ctor: LiquidGlassTextRoot,
    propKeys: TEXT_PROP_KEYS,
    defaultDisplay: 'inline-block',
  },
  'shadcn-live-region-root': {
    ctor: ShadcnLiveRegionRoot,
    propKeys: LIVE_REGION_PROP_KEYS,
    defaultDisplay: 'block',
  },
  'duostrap-live-region-root': {
    ctor: DuostrapLiveRegionRoot,
    propKeys: LIVE_REGION_PROP_KEYS,
    defaultDisplay: 'block',
  },
  'shadcn-input-shell-root': {
    ctor: ShadcnInputShellRoot,
    propKeys: SHADCN_INPUT_SHELL_PROP_KEYS,
    defaultDisplay: 'block',
  },
  'shadcn-image-root': {
    ctor: ShadcnImageRoot,
    propKeys: SHADCN_IMAGE_PROP_KEYS,
    defaultDisplay: 'inline-block',
    exposeReadKeys: ['source', 'loadingStatus', 'fit'],
  },
  'brutalist-separator-root': {
    ctor: BrutalistSeparatorRoot,
    propKeys: SEPARATOR_PROP_KEYS,
    defaultDisplay: 'block',
    exposeReadKeys: ['orientation', 'decorative'],
  },
  'duostrap-separator-root': {
    ctor: DuostrapSeparatorRoot,
    propKeys: SEPARATOR_PROP_KEYS,
    defaultDisplay: 'block',
    exposeReadKeys: ['orientation', 'decorative'],
  },
  'liquid-glass-separator-root': {
    ctor: LiquidGlassSeparatorRoot,
    propKeys: SEPARATOR_PROP_KEYS,
    defaultDisplay: 'block',
    exposeReadKeys: ['orientation', 'decorative'],
  },
  'shadcn-separator-root': {
    ctor: ShadcnSeparatorRoot,
    propKeys: SHADCN_SEPARATOR_PROP_KEYS,
    defaultDisplay: 'block',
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
    defaultDisplay: 'block',
  },
  'liquid-glass-live-region-root': {
    ctor: LiquidGlassLiveRegionRoot,
    propKeys: LIVE_REGION_PROP_KEYS,
    defaultDisplay: 'block',
  },
  'brutalist-label-root': {
    ctor: BrutalistLabelRoot,
    propKeys: BASE_LABEL_PROP_KEYS,
    defaultDisplay: 'inline-block',
    supportsAssociations: true,
  },
  'duostrap-label-root': {
    ctor: DuostrapLabelRoot,
    propKeys: BASE_LABEL_PROP_KEYS,
    defaultDisplay: 'inline-block',
    supportsAssociations: true,
  },
  'liquid-glass-label-root': {
    ctor: LiquidGlassLabelRoot,
    propKeys: LIQUID_GLASS_LABEL_PROP_KEYS,
    defaultDisplay: 'inline-block',
    supportsAssociations: true,
  },

  // Live Brutalist Badge, Card (4/4), Skeleton, Spinner & Shadcn Card parts (Slice 2A)
  'brutalist-badge-root': {
    ctor: BrutalistBadgeRoot,
    propKeys: BADGE_PROP_KEYS,
    defaultDisplay: 'inline-block',
  },
  'brutalist-card-root': {
    ctor: BrutalistCardRoot,
    propKeys: CARD_ROOT_PROP_KEYS,
    defaultDisplay: 'block',
  },
  'brutalist-card-header': {
    ctor: BrutalistCardHeader,
    propKeys: CARD_DIVIDER_PROP_KEYS,
    defaultDisplay: 'block',
  },
  'brutalist-card-content': {
    ctor: BrutalistCardContent,
    propKeys: EMPTY_PROP_KEYS,
    defaultDisplay: 'block',
  },
  'brutalist-card-footer': {
    ctor: BrutalistCardFooter,
    propKeys: CARD_DIVIDER_PROP_KEYS,
    defaultDisplay: 'block',
  },
  'brutalist-skeleton-root': {
    ctor: BrutalistSkeletonRoot,
    propKeys: EMPTY_PROP_KEYS,
    defaultDisplay: 'block',
  },
  'brutalist-spinner-root': {
    ctor: BrutalistSpinnerRoot,
    propKeys: SPINNER_PROP_KEYS,
    defaultDisplay: 'inline-block',
  },
  'shadcn-card-header': {
    ctor: ShadcnCardHeader,
    propKeys: SHADCN_CARD_DIVIDER_PROP_KEYS,
    defaultDisplay: 'block',
  },
  'shadcn-card-content': {
    ctor: ShadcnCardContent,
    propKeys: SHADCN_CARD_CONTENT_PROP_KEYS,
    defaultDisplay: 'block',
  },
  'shadcn-card-footer': {
    ctor: ShadcnCardFooter,
    propKeys: SHADCN_CARD_DIVIDER_PROP_KEYS,
    defaultDisplay: 'block',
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
const FLEX_OR_GRID_CLASS_RE = /^(?:flex|inline-flex|grid|inline-grid)$/;

const FLEX_INHERIT_APPEARANCE = () =>
  ({
    display: 'inherit',
    alignItems: 'inherit',
    justifyContent: 'inherit',
    gap: 'inherit',
    flexDirection: 'inherit',
    flexWrap: 'inherit',
    width: '100%',
  }) as Partial<CSSStyleDeclaration>;

const registeredPreviewWc = new Map<string, string>();
const appliedSurfaceClasses = new WeakMap<HTMLElement, string[]>();
const appliedSurfaceStyleKeys = new WeakMap<HTMLElement, string[]>();

export function isCompiledPreviewWc(prototypeId: string): boolean {
  return Object.hasOwn(COMPILED_PREVIEW_WC, prototypeId);
}

export function getCompiledPreviewWcCtor(
  prototypeId: string
): CustomElementConstructor | undefined {
  return COMPILED_PREVIEW_WC[prototypeId]?.ctor;
}

export function ensurePreviewWcRegistered(
  prototypeId: string,
  proto?: Prototype<any, any>
): string {
  const cached = registeredPreviewWc.get(prototypeId);
  if (cached) return cached;

  const wcName = getPreviewWcName(prototypeId);
  if (!customElements.get(wcName)) {
    const compiled = COMPILED_PREVIEW_WC[prototypeId];
    if (compiled) {
      customElements.define(wcName, compiled.ctor);
    } else {
      if (!proto) {
        throw new Error(`[PrototypePreviewer] missing prototype definition for ${prototypeId}`);
      }
      const Ctor = AdaptToWebComponent(proto, {
        register: false,
        createVisualSink: createPreviewMaterialSink,
        residentMotion: { palette: createCanonicalMotionPalette },
        registerAs: wcName,
      });
      customElements.define(wcName, Ctor);
    }
  }

  registeredPreviewWc.set(prototypeId, wcName);
  return wcName;
}

function setHostStyleProperty(element: HTMLElement, key: string, value: string): void {
  if (key.startsWith('--') || key.includes('-')) {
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

  if (entry.propagateFlexAppearance) {
    const hasFlexOrGrid = nextClasses.some((token) => {
      const base = token.includes(':') ? token.slice(token.lastIndexOf(':') + 1) : token;
      return FLEX_OR_GRID_CLASS_RE.test(base);
    });
    target.styleProjection = hasFlexOrGrid ? FLEX_INHERIT_APPEARANCE : undefined;
  }

  const nextStyleEntries: Record<string, string> = {};
  if (typeof surfaceProps.surfaceStyle === 'string') {
    for (const declaration of surfaceProps.surfaceStyle.split(';')) {
      const colon = declaration.indexOf(':');
      if (colon === -1) continue;
      const key = declaration.slice(0, colon).trim();
      const value = declaration.slice(colon + 1).trim();
      if (key && value) nextStyleEntries[key] = value;
    }
  } else if (surfaceProps.surfaceStyle && typeof surfaceProps.surfaceStyle === 'object') {
    for (const [key, value] of Object.entries(
      surfaceProps.surfaceStyle as Record<string, unknown>
    )) {
      if (value !== undefined && value !== null) {
        nextStyleEntries[key] = String(value);
      }
    }
  }
  if (!hasExplicitDisplayClass && !Object.hasOwn(nextStyleEntries, 'display')) {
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
