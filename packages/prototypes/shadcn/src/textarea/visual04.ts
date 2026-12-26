import { tw, type Definition, type ReadHandle } from '@proto.ui/core/authoring';
import { SHADCN_STYLE_IDS } from '../style-scope/ids';
import { setupShadcnStyleSelection04 } from '../style-scope/authoring';
import { TEXTAREA_FOCUS, TEXTAREA_INVALID, TEXTAREA_SURFACE } from './paint';

export const TEXTAREA_PROJECTED_STYLES = SHADCN_STYLE_IDS;

/** Same Base editor and optional Field binding; no value/focus/validation ownership here. */
export function setupTextareaVisual04(
  def: Definition,
  state: {
    readonly disabled: ReadHandle<boolean>;
    readonly focusVisible: ReadHandle<boolean>;
  },
  invalid?: ReadHandle<boolean>
) {
  const style = setupShadcnStyleSelection04(def, 'new-york-v4');
  const colorScheme = def.meta.preference('preference.colorScheme');
  const viewport = def.meta.preference('preference.viewport');
  def.rule({
    when: () => true,
    style: tw(
      'flex field-sizing-content min-h-16 w-full border text-foreground outline-none placeholder:text-muted-foreground'
    ),
  });
  for (const profile of SHADCN_STYLE_IDS) {
    def.rule({
      when: (read) => read.get(style) === profile,
      style: tw(TEXTAREA_SURFACE[profile]),
    });
    def.rule({
      when: (read) => read.get(style) === profile && read.get(viewport) === 'wide',
      style: tw(
        profile === 'lyra' ? 'text-xs' : profile === 'mira' ? 'text-xs leading-relaxed' : 'text-sm'
      ),
    });
    if (invalid === undefined) {
      def.rule({
        when: (read) => read.get(style) === profile && read.get(state.focusVisible),
        style: tw(TEXTAREA_FOCUS[profile]),
      });
    } else {
      def.rule({
        when: (read) =>
          read.get(style) === profile && read.get(state.focusVisible) && !read.get(invalid),
        style: tw(TEXTAREA_FOCUS[profile]),
      });
    }
    if (invalid !== undefined) {
      def.rule({
        when: (read) => read.get(style) === profile && read.get(invalid),
        style: tw(TEXTAREA_INVALID[profile]),
      });
      def.rule({
        when: (read) =>
          read.get(style) === profile && read.get(invalid) && read.get(colorScheme) === 'dark',
        style: tw(
          profile === 'sera'
            ? 'border-b-destructive/50'
            : profile === 'new-york-v4'
              ? 'ring-destructive/40'
              : 'border-destructive/50 ring-destructive/40'
        ),
      });
      if (profile === 'new-york-v4') {
        def.rule({
          when: (read) =>
            read.get(style) === profile && read.get(invalid) && read.get(state.focusVisible),
          style: tw('ring-3'),
        });
      }
    }
  }
  def.rule({
    when: (read) => read.get(state.disabled),
    style: tw('cursor-not-allowed opacity-50'),
  });
  for (const profile of ['vega', 'nova', 'lyra', 'mira', 'new-york-v4'] as const) {
    def.rule({
      when: (read) => read.get(style) === profile && read.get(colorScheme) === 'dark',
      style: tw('bg-input/30'),
    });
  }
  for (const profile of ['nova', 'lyra', 'maia', 'luma', 'rhea'] as const) {
    def.rule({
      when: (read) => read.get(style) === profile && read.get(state.disabled),
      style: tw('bg-input/50'),
    });
    def.rule({
      when: (read) =>
        read.get(style) === profile && read.get(state.disabled) && read.get(colorScheme) === 'dark',
      style: tw('bg-input/80'),
    });
  }
  return style;
}
