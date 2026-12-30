import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asTreeToggle } from '@proto.ui/prototypes-base/tree';
import { setupShadcnProfilePaint04 } from '../style-scope/authoring';

const TOGGLE_PROFILE = [
  ['vega', 'rounded-md border border-transparent bg-clip-padding text-sm font-medium'],
  ['nova', 'rounded-lg border border-transparent bg-clip-padding text-sm font-medium'],
  [
    'maia',
    'rounded-[var(--pui-radius-4xl)] border border-transparent bg-clip-padding text-sm font-medium',
  ],
  ['lyra', 'rounded-none border border-transparent bg-clip-padding text-xs font-medium'],
  [
    'mira',
    'rounded-md border border-transparent bg-clip-padding text-xs leading-relaxed font-medium',
  ],
  [
    'luma',
    'rounded-[var(--pui-radius-4xl)] border border-transparent bg-clip-padding text-sm font-medium',
  ],
  [
    'sera',
    'rounded-none border border-transparent bg-clip-padding text-xs font-semibold uppercase tracking-widest',
  ],
  [
    'rhea',
    'rounded-[var(--pui-radius-2xl)] border border-transparent bg-clip-padding text-sm font-medium',
  ],
  ['new-york-v4', 'rounded-md text-sm font-medium'],
] as const;
const TOGGLE_SIZE_DEFAULT = [
  ['vega', 'h-9 gap-1.5 px-2.5'],
  ['nova', 'h-8 gap-1.5 px-2.5'],
  ['maia', 'h-9 gap-1.5 px-3'],
  ['lyra', 'h-8 gap-1.5 px-2.5'],
  ['mira', 'h-7 gap-1 px-2'],
  ['luma', 'h-9 gap-1.5 px-3'],
  ['sera', 'h-10 gap-1.5 px-6'],
  ['rhea', 'h-8 gap-1.5 px-3'],
  ['new-york-v4', 'h-9 gap-2 px-4 py-2'],
] as const;
const TOGGLE_SIZE_ICON = [
  ['vega', 'h-7 w-7 p-0'],
  ['nova', 'h-6 w-6 p-0'],
  ['maia', 'h-7 w-7 p-0'],
  ['lyra', 'h-6 w-6 p-0'],
  ['mira', 'h-6 w-6 p-0'],
  ['luma', 'h-7 w-7 p-0'],
  ['sera', 'h-7 w-7 p-0'],
  ['rhea', 'h-6 w-6 p-0'],
  ['new-york-v4', 'h-7 w-7 p-0'],
] as const;
const TOGGLE_FOCUS = [
  ['vega', 'border-ring ring-3 ring-ring/50'],
  ['nova', 'border-ring ring-3 ring-ring/50'],
  ['maia', 'border-ring ring-3 ring-ring/50'],
  ['lyra', 'border-ring ring-1 ring-ring/50'],
  ['mira', 'border-ring ring-2 ring-ring/30'],
  ['luma', 'border-ring ring-3 ring-ring/30'],
  ['sera', 'border-ring ring-2 ring-ring/30'],
  ['rhea', 'border-ring ring-3 ring-ring/30'],
  ['new-york-v4', 'border-ring ring-3 ring-ring/50'],
] as const;

export default definePrototype({
  name: 'shadcn-tree-toggle',
  setup(def) {
    const { disabled, hovered, pressed, focusVisible } = asTreeToggle();
    const props = def.props.define({
      size: { type: 'enum', options: ['default', 'icon'], default: 'default', empty: 'fallback' },
    });
    const colorScheme = def.meta.preference('preference.colorScheme');
    const reducedMotion = def.meta.preference('preference.reducedMotion');
    def.rule({
      when: () => true,
      style: tw(
        'inline-flex shrink-0 items-center justify-center whitespace-nowrap transition-all outline-none select-none text-foreground bg-transparent cursor-pointer'
      ),
    });
    const style = setupShadcnProfilePaint04(def, TOGGLE_PROFILE, 'nova');
    const lit = def.derive('lit', (read) => read.get(hovered) && !read.get(disabled));
    for (let i = 0; i < TOGGLE_SIZE_DEFAULT.length; i++) {
      const profile = TOGGLE_SIZE_DEFAULT[i]![0];
      const tokens = TOGGLE_SIZE_DEFAULT[i]![1];
      def.rule({
        when: (read) => read.get(style) === profile && read.get(props.size) === 'default',
        style: tw(tokens),
      });
    }
    for (let i = 0; i < TOGGLE_SIZE_ICON.length; i++) {
      const profile = TOGGLE_SIZE_ICON[i]![0];
      const tokens = TOGGLE_SIZE_ICON[i]![1];
      def.rule({
        when: (read) => read.get(style) === profile && read.get(props.size) === 'icon',
        style: tw(tokens),
      });
    }
    def.rule({
      when: (read) => read.get(lit) && read.get(style) !== 'new-york-v4',
      style: tw('bg-muted text-foreground'),
    });
    def.rule({
      when: (read) => read.get(lit) && read.get(style) === 'new-york-v4',
      style: tw('bg-accent text-accent-foreground'),
    });
    def.rule({
      when: (read) =>
        read.get(lit) && read.get(style) !== 'new-york-v4' && read.get(colorScheme) === 'dark',
      style: tw('bg-muted/50'),
    });
    def.rule({
      when: (read) =>
        read.get(lit) && read.get(style) === 'new-york-v4' && read.get(colorScheme) === 'dark',
      style: tw('bg-accent/50'),
    });
    def.rule({
      when: (read) =>
        read.get(pressed) &&
        !read.get(disabled) &&
        read.get(style) !== 'new-york-v4' &&
        read.get(reducedMotion) !== 'reduce',
      style: tw('translate-y-px'),
    });
    for (let i = 0; i < TOGGLE_FOCUS.length; i++) {
      const profile = TOGGLE_FOCUS[i]![0];
      const tokens = TOGGLE_FOCUS[i]![1];
      def.rule({
        when: (read) => read.get(style) === profile && read.get(focusVisible),
        style: tw(tokens),
      });
    }
    def.rule({
      when: (read) => read.get(focusVisible),
      style: tw('forced-colors-focus-outline'),
    });
    def.rule({
      when: (read) => read.get(disabled),
      style: tw('pointer-events-none opacity-50 cursor-default'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
