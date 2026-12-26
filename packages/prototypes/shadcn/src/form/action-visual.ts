import { tw, type Definition } from '@proto.ui/core/authoring';
import type { FormActionHookResult } from '@proto.ui/prototypes-base/form/submit/proto';
import { setupShadcnStyleSelection04 } from '../style-scope/authoring';
import { SHADCN_STYLE_IDS, type ShadcnStyleId } from '../style-scope/ids';
export type ShadcnFormActionVariant = 'default' | 'secondary' | 'outline' | 'destructive' | 'ghost';
export type ShadcnFormActionSize = 'default' | 'sm' | 'lg';

/** Pinned Button paint across styleProfiles; Base Form remains the sole action owner. */
const ACTION_SURFACE: Record<`${ShadcnStyleId}-${ShadcnFormActionSize}`, string> = {
  'vega-default':
    'h-9 gap-1.5 px-2.5 rounded-md border border-transparent bg-clip-padding text-sm font-medium',
  'vega-sm':
    'h-8 gap-1 px-2.5 rounded-md border border-transparent bg-clip-padding text-sm font-medium',
  'vega-lg':
    'h-10 gap-1.5 px-2.5 rounded-md border border-transparent bg-clip-padding text-sm font-medium',
  'nova-default':
    'h-8 gap-1.5 px-2.5 rounded-lg border border-transparent bg-clip-padding text-sm font-medium',
  'nova-sm':
    'h-7 gap-1 px-2.5 rounded-md border border-transparent bg-clip-padding text-xs font-medium',
  'nova-lg':
    'h-9 gap-1.5 px-2.5 rounded-lg border border-transparent bg-clip-padding text-sm font-medium',
  'maia-default':
    'h-9 gap-1.5 px-3 rounded-[var(--pui-radius-4xl)] border border-transparent bg-clip-padding text-sm font-medium',
  'maia-sm':
    'h-8 gap-1 px-3 rounded-[var(--pui-radius-4xl)] border border-transparent bg-clip-padding text-sm font-medium',
  'maia-lg':
    'h-10 gap-1.5 px-4 rounded-[var(--pui-radius-4xl)] border border-transparent bg-clip-padding text-sm font-medium',
  'lyra-default':
    'h-8 gap-1.5 px-2.5 rounded-none border border-transparent bg-clip-padding text-xs font-medium',
  'lyra-sm':
    'h-7 gap-1 px-2.5 rounded-none border border-transparent bg-clip-padding text-xs font-medium',
  'lyra-lg':
    'h-9 gap-1.5 px-2.5 rounded-none border border-transparent bg-clip-padding text-xs font-medium',
  'mira-default':
    'h-7 gap-1 px-2 rounded-md border border-transparent bg-clip-padding text-xs leading-relaxed font-medium',
  'mira-sm':
    'h-6 gap-1 px-2 rounded-md border border-transparent bg-clip-padding text-xs leading-relaxed font-medium',
  'mira-lg':
    'h-8 gap-1 px-2.5 rounded-md border border-transparent bg-clip-padding text-xs leading-relaxed font-medium',
  'luma-default':
    'h-9 gap-1.5 px-3 rounded-[var(--pui-radius-4xl)] border border-transparent bg-clip-padding text-sm font-medium',
  'luma-sm':
    'h-8 gap-1 px-3 rounded-[var(--pui-radius-4xl)] border border-transparent bg-clip-padding text-sm font-medium',
  'luma-lg':
    'h-10 gap-1.5 px-4 rounded-[var(--pui-radius-4xl)] border border-transparent bg-clip-padding text-sm font-medium',
  'sera-default':
    'h-10 gap-1.5 px-6 rounded-none border border-transparent bg-clip-padding text-xs font-semibold uppercase tracking-widest',
  'sera-sm':
    'h-9 gap-1 px-4 rounded-none border border-transparent bg-clip-padding text-xs font-semibold uppercase tracking-widest',
  'sera-lg':
    'h-11 gap-1.5 px-8 rounded-none border border-transparent bg-clip-padding text-xs font-semibold uppercase tracking-widest',
  'rhea-default':
    'h-8 gap-1.5 px-3 rounded-[var(--pui-radius-2xl)] border border-transparent bg-clip-padding text-sm font-medium',
  'rhea-sm':
    'h-7 gap-1 px-3 rounded-[var(--pui-radius-2xl)] border border-transparent bg-clip-padding text-sm font-medium',
  'rhea-lg':
    'h-9 gap-1.5 px-4 rounded-[var(--pui-radius-2xl)] border border-transparent bg-clip-padding text-sm font-medium',
  'new-york-v4-default': 'h-9 gap-2 px-4 py-2 rounded-md text-sm font-medium',
  'new-york-v4-sm': 'h-8 gap-1.5 px-3 rounded-md text-sm font-medium',
  'new-york-v4-lg': 'h-10 gap-2 px-6 rounded-md text-sm font-medium',
};

const ACTION_FOCUS: Record<ShadcnStyleId, string> = {
  vega: 'border-ring ring-3 ring-ring/50',
  nova: 'border-ring ring-3 ring-ring/50',
  maia: 'border-ring ring-3 ring-ring/50',
  lyra: 'border-ring ring-1 ring-ring/50',
  mira: 'border-ring ring-2 ring-ring/30',
  luma: 'border-ring ring-3 ring-ring/30',
  sera: 'border-ring ring-2 ring-ring/30',
  rhea: 'border-ring ring-3 ring-ring/30',
  'new-york-v4': 'border-ring ring-3 ring-ring/50',
};

const ACTION_OUTLINE: Record<ShadcnStyleId, string> = {
  vega: 'border-border bg-background text-foreground shadow-xs',
  nova: 'border-border bg-background text-foreground',
  maia: 'border-border bg-input/30 text-foreground',
  lyra: 'border-border bg-background text-foreground',
  mira: 'border-border bg-transparent text-foreground',
  luma: 'border-border bg-background text-foreground',
  sera: 'border-border bg-transparent text-foreground',
  rhea: 'border-border bg-background text-foreground',
  'new-york-v4': 'border border-border bg-background text-foreground shadow-xs',
};

const ACTION_OUTLINE_HOVER: Record<ShadcnStyleId, string> = {
  vega: 'bg-muted text-foreground',
  nova: 'bg-muted text-foreground',
  maia: 'bg-input/50 text-foreground',
  lyra: 'bg-muted text-foreground',
  mira: 'bg-input/50 text-foreground',
  luma: 'bg-muted text-foreground',
  sera: 'bg-muted text-foreground',
  rhea: 'bg-muted text-foreground',
  'new-york-v4': 'bg-accent text-accent-foreground',
};

const VARIANTS: readonly ShadcnFormActionVariant[] = [
  'default',
  'secondary',
  'outline',
  'destructive',
  'ghost',
];
const SIZES: readonly ShadcnFormActionSize[] = ['default', 'sm', 'lg'];

export function setupFormActionVisual04(
  def: Definition,
  state: FormActionHookResult,
  action: 'submit' | 'reset'
) {
  const props = def.props.define({
    variant: {
      type: 'enum',
      options: ['default', 'secondary', 'outline', 'destructive', 'ghost'],
      default: action === 'submit' ? 'default' : 'secondary',
      empty: 'fallback',
    },
    size: {
      type: 'enum',
      options: ['default', 'sm', 'lg'],
      default: 'default',
      empty: 'fallback',
    },
  });
  const style = setupShadcnStyleSelection04(def, 'nova');
  const reducedMotion = def.meta.preference('preference.reducedMotion');
  const colorScheme = def.meta.preference('preference.colorScheme');
  def.rule({
    when: () => true,
    style: tw(
      'inline-flex shrink-0 items-center justify-center whitespace-nowrap transition-all outline-none select-none cursor-pointer'
    ),
  });
  def.rule({
    when: (read) => read.get(reducedMotion) === 'reduce',
    style: tw('transition-none'),
  });

  // Base variant fills
  def.rule({
    when: (read) => read.get(props.variant) === 'default',
    style: tw('bg-primary text-primary-foreground'),
  });
  def.rule({
    when: (read) => read.get(props.variant) === 'secondary',
    style: tw('bg-secondary text-secondary-foreground'),
  });
  def.rule({
    when: (read) => read.get(props.variant) === 'ghost',
    style: tw('bg-transparent text-foreground'),
  });
  def.rule({
    when: (read) => read.get(style) !== 'new-york-v4' && read.get(props.variant) === 'destructive',
    style: tw('bg-destructive/10 text-destructive'),
  });
  def.rule({
    when: (read) => read.get(style) === 'new-york-v4' && read.get(props.variant) === 'destructive',
    style: tw('bg-destructive text-destructive-foreground'),
  });
  def.rule({
    when: (read) =>
      read.get(colorScheme) === 'dark' &&
      read.get(style) === 'new-york-v4' &&
      read.get(props.variant) === 'destructive',
    style: tw('bg-destructive/60'),
  });

  for (const profile of SHADCN_STYLE_IDS) {
    for (const size of SIZES) {
      def.rule({
        when: (read) => read.get(style) === profile && read.get(props.size) === size,
        style: tw(ACTION_SURFACE[`${profile}-${size}`]),
      });
    }
    def.rule({
      when: (read) => read.get(style) === profile && read.get(props.variant) === 'outline',
      style: tw(ACTION_OUTLINE[profile]),
    });
    for (const variant of VARIANTS) {
      def.rule({
        when: (read) =>
          read.get(style) === profile &&
          read.get(props.variant) === variant &&
          read.get(state.hovered) === true &&
          read.get(state.disabled) === false,
        style: tw(
          variant === 'default'
            ? profile === 'new-york-v4'
              ? 'bg-primary/90'
              : 'bg-primary/80'
            : variant === 'secondary'
              ? profile === 'new-york-v4'
                ? 'bg-secondary/80'
                : 'bg-[color-mix(in_oklch,var(--secondary),var(--foreground)_5%)]'
              : variant === 'outline'
                ? ACTION_OUTLINE_HOVER[profile]
                : variant === 'destructive'
                  ? profile === 'new-york-v4'
                    ? 'bg-destructive/90'
                    : 'bg-destructive/20'
                  : profile === 'new-york-v4'
                    ? 'bg-accent text-accent-foreground'
                    : 'bg-muted text-foreground'
        ),
      });
    }
    if (profile !== 'new-york-v4') {
      def.rule({
        when: (read) =>
          read.get(style) === profile &&
          read.get(state.pressed) === true &&
          read.get(state.disabled) === false &&
          read.get(reducedMotion) !== 'reduce',
        style: tw('translate-y-px'),
      });
    }
  }

  // Dark mode refinements for outline, destructive, and ghost variants
  def.rule({
    when: (read) =>
      read.get(colorScheme) === 'dark' &&
      read.get(props.variant) === 'outline' &&
      read.get(style) !== 'luma' &&
      read.get(style) !== 'rhea' &&
      read.get(style) !== 'sera',
    style: tw('border-input bg-input/30'),
  });
  def.rule({
    when: (read) =>
      read.get(colorScheme) === 'dark' &&
      read.get(props.variant) === 'outline' &&
      read.get(state.hovered) === true &&
      read.get(state.disabled) === false,
    style: tw('bg-input/50'),
  });
  def.rule({
    when: (read) =>
      read.get(colorScheme) === 'dark' &&
      read.get(style) !== 'new-york-v4' &&
      read.get(props.variant) === 'destructive',
    style: tw('bg-destructive/20'),
  });
  def.rule({
    when: (read) =>
      read.get(colorScheme) === 'dark' &&
      read.get(style) !== 'new-york-v4' &&
      read.get(props.variant) === 'destructive' &&
      read.get(state.hovered) === true &&
      read.get(state.disabled) === false,
    style: tw('bg-destructive/30'),
  });
  def.rule({
    when: (read) =>
      read.get(colorScheme) === 'dark' &&
      read.get(props.variant) === 'ghost' &&
      read.get(state.hovered) === true &&
      read.get(state.disabled) === false,
    style: tw('bg-muted/50'),
  });
  for (const profile of SHADCN_STYLE_IDS) {
    def.rule({
      when: (read) => read.get(style) === profile && read.get(state.focusVisible) === true,
      style: tw(ACTION_FOCUS[profile]),
    });
  }
  def.rule({
    when: (read) =>
      read.get(state.focusVisible) === true && read.get(props.variant) === 'destructive',
    style: tw('border-destructive/40 ring-destructive/20'),
  });
  def.rule({
    when: (read) =>
      read.get(colorScheme) === 'dark' &&
      read.get(state.focusVisible) === true &&
      read.get(props.variant) === 'destructive',
    style: tw('ring-destructive/40'),
  });

  def.rule({
    when: (read) => read.get(state.disabled) === true,
    style: tw('pointer-events-none opacity-50'),
  });
  return style;
}
