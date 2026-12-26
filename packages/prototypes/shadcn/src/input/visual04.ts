import { tw, type Definition, type ReadHandle } from '@proto.ui/core/authoring';
import { SHADCN_STYLE_IDS } from '../style-scope/ids';
import { setupShadcnStyleSelection04 } from '../style-scope/authoring';
import { INPUT_FOCUS, INPUT_INVALID, INPUT_SURFACE } from './paint';

/** Paint only: the Base Input editor owns editing, focus and validation state. */
export function setupInputVisual04(
  def: Definition,
  state: {
    readonly disabled: ReadHandle<boolean>;
    readonly focusVisible: ReadHandle<boolean>;
  },
  invalid:
    | { readonly kind: 'none' }
    | { readonly kind: 'some'; readonly value: ReadHandle<boolean> } = { kind: 'none' },
  fieldControl = false
) {
  const style = setupShadcnStyleSelection04(def, 'nova');
  const colorScheme = def.meta.preference('preference.colorScheme');
  const viewport = def.meta.preference('preference.viewport');
  def.rule({
    when: () => true,
    style: tw('w-full min-w-0 border text-foreground outline-none'),
  });
  if (!fieldControl) {
    // Existing standalone selection paint is a Proto extension, not a Base editing API.
    def.rule({
      when: () => true,
      style: tw('selection:bg-primary selection:text-primary-foreground'),
    });
  }
  def.rule({
    when: () => true,
    style: tw('placeholder:text-muted-foreground'),
  });
  for (let i = 0; i < SHADCN_STYLE_IDS.length; i++) {
    const profile = SHADCN_STYLE_IDS[i]!;
    def.rule({
      when: (read) => read.get(style) === profile,
      style: tw(INPUT_SURFACE[profile]),
    });
    if (invalid.kind === 'none') {
      def.rule({
        when: (read) => read.get(style) === profile && read.get(state.focusVisible),
        style: tw(INPUT_FOCUS[profile]),
      });
    } else {
      const invalidState = invalid.value;
      def.rule({
        when: (read) =>
          read.get(style) === profile && read.get(state.focusVisible) && !read.get(invalidState),
        style: tw(INPUT_FOCUS[profile]),
      });
    }
    def.rule({
      when: (read) => read.get(style) === profile && read.get(viewport) === 'wide',
      style: tw(
        profile === 'lyra' ? 'text-xs' : profile === 'mira' ? 'text-xs leading-relaxed' : 'text-sm'
      ),
    });
    if (invalid.kind === 'some') {
      const invalidState = invalid.value;
      def.rule({
        when: (read) => read.get(style) === profile && read.get(invalidState),
        style: tw(INPUT_INVALID[profile]),
      });
      def.rule({
        when: (read) =>
          read.get(style) === profile && read.get(invalidState) && read.get(colorScheme) === 'dark',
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
            read.get(style) === profile && read.get(invalidState) && read.get(state.focusVisible),
          style: tw('ring-3'),
        });
      }
    }
  }
  def.rule({
    when: (read) => read.get(state.disabled),
    style: tw('pointer-events-none cursor-not-allowed opacity-50'),
  });
  def.rule({
    when: (read) => read.get(state.focusVisible),
    style: tw('forced-colors-focus-outline'),
  });
  for (let i = 0; i < SHADCN_STYLE_IDS.length; i++) {
    const profile = SHADCN_STYLE_IDS[i]!;
    if (profile === 'sera') continue;
    def.rule({
      when: (read) => read.get(style) === profile && read.get(colorScheme) === 'dark',
      style: tw('bg-input/30'),
    });
  }
  for (let i = 0; i < SHADCN_STYLE_IDS.length; i++) {
    const profile = SHADCN_STYLE_IDS[i]!;
    if (profile === 'sera') continue;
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
