import { tw, type Definition } from '@proto.ui/core/authoring';
import type { NumberFieldStepHookResult } from '@proto.ui/prototypes-base/number-field/increment/proto';
import { setupShadcnStyleSelection04 } from '../style-scope/authoring';
import { SHADCN_STYLE_IDS } from '../style-scope/ids';

/** Proto steppers borrowing the pinned Button outline/icon face; Base still owns stepping. */
const STEP_SURFACE = {
  vega: 'size-9 rounded-md border-border bg-background text-sm shadow-xs',
  nova: 'size-8 rounded-lg border-border bg-background text-sm',
  maia: 'size-9 rounded-[var(--pui-radius-4xl)] border-border bg-input/30 text-sm',
  lyra: 'size-8 rounded-none border-border bg-background text-xs',
  mira: 'size-7 rounded-md border-border bg-transparent text-xs leading-relaxed',
  luma: 'size-9 rounded-[var(--pui-radius-4xl)] border-border bg-background text-sm',
  sera: 'size-10 rounded-none border-border bg-transparent text-xs font-semibold uppercase tracking-widest',
  rhea: 'size-8 rounded-[var(--pui-radius-2xl)] border-transparent bg-input/50 text-sm',
  'new-york-v4': 'size-9 rounded-md border-border bg-background text-sm shadow-xs',
} as const;
const STEP_HOVER = {
  vega: 'bg-accent text-accent-foreground',
  nova: 'bg-accent text-accent-foreground',
  maia: 'bg-muted text-foreground',
  lyra: 'bg-accent text-accent-foreground',
  mira: 'bg-muted text-foreground',
  luma: 'bg-muted text-foreground',
  sera: 'bg-muted text-foreground',
  rhea: 'bg-muted text-foreground',
  'new-york-v4': 'bg-accent text-accent-foreground',
} as const;
const STEP_FOCUS = {
  vega: 'border-ring ring-3 ring-ring/50 forced-colors-focus-outline',
  nova: 'border-ring ring-3 ring-ring/50 forced-colors-focus-outline',
  maia: 'border-ring ring-3 ring-ring/50 forced-colors-focus-outline',
  lyra: 'border-ring ring-1 ring-ring/50 forced-colors-focus-outline',
  mira: 'border-ring ring-2 ring-ring/30 forced-colors-focus-outline',
  luma: 'border-ring ring-3 ring-ring/30 forced-colors-focus-outline',
  sera: 'border-ring ring-2 ring-ring/30 forced-colors-focus-outline',
  rhea: 'border-ring ring-3 ring-ring/30 forced-colors-focus-outline',
  'new-york-v4': 'border-ring ring-3 ring-ring/50 forced-colors-focus-outline',
} as const;
export function setupNumberFieldStepVisual(def: Definition, state: NumberFieldStepHookResult) {
  const { hovered, pressed } = state;
  const style = setupShadcnStyleSelection04(def, 'nova');
  const colorScheme = def.meta.preference('preference.colorScheme');
  const reducedMotion = def.meta.preference('preference.reducedMotion');
  def.rule({
    when: () => true,
    style: tw(
      'inline-flex shrink-0 items-center justify-center border p-0 text-foreground font-medium outline-none select-none cursor-pointer transition-colors'
    ),
  });
  for (const profile of SHADCN_STYLE_IDS) {
    def.rule({
      when: (read) => read.get(style) === profile,
      style: tw(STEP_SURFACE[profile]),
    });
    def.rule({
      when: (read) => read.get(style) === profile && read.get(hovered) === true,
      style: tw(STEP_HOVER[profile]),
    });
  }
  for (const profile of ['vega', 'nova', 'maia', 'lyra', 'mira', 'new-york-v4'] as const) {
    def.rule({
      when: (read) => read.get(style) === profile && read.get(colorScheme) === 'dark',
      style: tw('bg-input/30 border-input'),
    });
    def.rule({
      when: (read) =>
        read.get(style) === profile &&
        read.get(colorScheme) === 'dark' &&
        read.get(hovered) === true,
      style: tw('bg-input/50'),
    });
  }
  for (const profile of ['luma', 'sera'] as const) {
    def.rule({
      when: (read) => read.get(style) === profile && read.get(colorScheme) === 'dark',
      style: tw('bg-transparent border-input'),
    });
    def.rule({
      when: (read) =>
        read.get(style) === profile &&
        read.get(colorScheme) === 'dark' &&
        read.get(hovered) === true,
      style: tw('bg-input/30'),
    });
  }
  def.rule({
    when: (read) => read.get(style) === 'rhea' && read.get(colorScheme) === 'dark',
    style: tw('bg-input/30 border-transparent'),
  });
  def.rule({
    when: (read) =>
      read.get(style) === 'rhea' && read.get(colorScheme) === 'dark' && read.get(hovered) === true,
    style: tw('bg-input/50'),
  });
  def.rule({
    when: (read) =>
      read.get(pressed) === true &&
      read.get(style) !== 'new-york-v4' &&
      read.get(reducedMotion) !== 'reduce',
    style: tw('translate-y-px'),
  });
  def.rule({
    when: (read) => read.get(pressed) === true && read.get(style) === 'new-york-v4',
    style: tw('bg-accent/80'),
  });
  for (const profile of SHADCN_STYLE_IDS) {
    def.rule({
      when: (read) => read.get(style) === profile && read.get(state.focusVisible) === true,
      style: tw(STEP_FOCUS[profile]),
    });
  }
  def.rule({
    when: (read) => read.get(state.disabled) === true,
    style: tw('pointer-events-none opacity-50 cursor-not-allowed'),
  });
  return style;
}
