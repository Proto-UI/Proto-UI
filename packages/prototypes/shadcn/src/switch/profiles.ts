import { SHADCN_STYLE_IDS, type ShadcnStyleId } from '../style-scope/ids';

export const SWITCH_PROJECTED_STYLES = SHADCN_STYLE_IDS;

/**
 * Per-profile surface carrier tokens from the pinned upstream recipes:
 * apps/v4/registry/styles/style-{vega,nova,maia,lyra,mira,luma,sera,rhea}.css
 * `.cn-switch` (radius/border/shadow carriers), plus the retained new-york-v4
 * component baseline.
 */
export const PROFILE_SURFACE: Readonly<Record<ShadcnStyleId, string>> = {
  'new-york-v4': 'rounded-full border border-transparent shadow-xs',
  vega: 'rounded-full border border-transparent shadow-xs',
  nova: 'rounded-full border border-transparent',
  maia: 'rounded-full border border-transparent',
  lyra: 'rounded-full border border-transparent',
  mira: 'rounded-full border border-transparent',
  luma: 'rounded-full border-2',
  sera: 'rounded-none border',
  rhea: 'rounded-[var(--pui-radius-2xl)] border-2 border-transparent',
};

/** data-[size=default|sm] geometry per recipe. New York keeps rem units. */
export const PROFILE_SIZE: Readonly<Record<`${ShadcnStyleId}-${'default' | 'sm'}`, string>> = {
  'new-york-v4-default': 'w-8 h-[1.15rem]',
  'new-york-v4-sm': 'w-6 h-3.5',
  'vega-default': 'w-[32px] h-[18.4px]',
  'vega-sm': 'w-[24px] h-[14px]',
  'nova-default': 'w-[32px] h-[18.4px]',
  'nova-sm': 'w-[24px] h-[14px]',
  'maia-default': 'w-[32px] h-[18.4px]',
  'maia-sm': 'w-[24px] h-[14px]',
  'lyra-default': 'w-[32px] h-[18.4px]',
  'lyra-sm': 'w-[24px] h-[14px]',
  'mira-default': 'w-[28px] h-[16.6px]',
  'mira-sm': 'w-[24px] h-[14px]',
  'luma-default': 'w-11 h-5',
  'luma-sm': 'w-7 h-4',
  'sera-default': 'w-8.25 h-4.5',
  'sera-sm': 'w-6.25 h-3.5',
  'rhea-default': 'w-8 h-5',
  'rhea-sm': 'w-6 h-4',
};

/** Unchecked track tint (light); `data-unchecked:bg-*` per recipe. */
export const PROFILE_UNCHECKED_BG: Readonly<Record<ShadcnStyleId, string>> = {
  'new-york-v4': 'bg-input',
  vega: 'bg-input',
  nova: 'bg-input',
  maia: 'bg-input',
  lyra: 'bg-input',
  mira: 'bg-input',
  luma: 'bg-input/90',
  sera: 'bg-input',
  rhea: 'bg-input/90',
};

/** `dark:data-unchecked:bg-*`; remaining profiles retain their ordinary track tint. */
export const PROFILE_UNCHECKED_DARK_BG: Readonly<Record<ShadcnStyleId, string>> = {
  'new-york-v4': 'bg-input/80',
  vega: 'bg-input/80',
  nova: 'bg-input/80',
  maia: 'bg-input/80',
  lyra: 'bg-input/80',
  mira: 'bg-input/80',
  luma: 'bg-input/90',
  sera: 'bg-input',
  rhea: 'bg-input/90',
};

/** `focus-visible:border-ring focus-visible:ring-ring/*` + ring width per recipe. */
export const PROFILE_FOCUS: Readonly<Record<ShadcnStyleId, string>> = {
  'new-york-v4': 'border-ring ring-3 ring-ring/50',
  vega: 'border-ring ring-3 ring-ring/50',
  nova: 'border-ring ring-3 ring-ring/50',
  maia: 'border-ring ring-[3px] ring-ring/50',
  lyra: 'border-ring ring-1 ring-ring/50',
  mira: 'border-ring ring-2 ring-ring/30',
  luma: 'border-ring ring-3 ring-ring/30',
  sera: 'border-ring ring-2 ring-ring/30',
  rhea: 'border-ring ring-3 ring-ring/30',
};

/** `aria-invalid:ring-*` widths match each profile's focus ring width. */
export const PROFILE_INVALID_RING = {
  vega: 'ring-3',
  nova: 'ring-3',
  maia: 'ring-[3px]',
  lyra: 'ring-1',
  mira: 'ring-2',
  luma: 'ring-3',
  sera: 'ring-2',
  rhea: 'ring-3',
} as const;

/** Profiles whose unchecked track paints a recipe border color. */
export const PROFILE_UNCHECKED_BORDER: Partial<Readonly<Record<ShadcnStyleId, string>>> = {
  luma: 'border-transparent',
  sera: 'border-input/50',
};

/** Profiles whose checked track paints `data-checked:border-primary`. */
export const PROFILE_CHECKED_BORDER: Readonly<Record<ShadcnStyleId, boolean>> = {
  'new-york-v4': false,
  vega: false,
  nova: false,
  maia: false,
  lyra: false,
  mira: false,
  luma: true,
  sera: true,
  rhea: true,
};

/**
 * The bounded hit lease stays a Rhea-only acquisition: it compensates the
 * compact h-5/w-8 (sm h-4/w-6) track and remains the only measured
 * owner-relative self-region extension for this family. Other profiles keep
 * their border-box hit region; widening the lease is a separate acceptance.
 */
export const SWITCH_HIT_REGION = {
  role: 'switch-hit',
  staticHitInset: {
    top: { value: 0.5, unit: 'rem' },
    right: { value: 0.75, unit: 'rem' },
    bottom: { value: 0.5, unit: 'rem' },
    left: { value: 0.75, unit: 'rem' },
  },
} as const;
