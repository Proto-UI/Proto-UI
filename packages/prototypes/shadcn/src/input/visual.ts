import { tw, type DefHandle, type State } from '@proto.ui/core';
import { setupShadcnStyleSelection, SHADCN_STYLE_IDS, type ShadcnStyleProps } from '../style-scope';
import { INPUT_FOCUS, INPUT_INVALID, INPUT_SURFACE } from './paint';

/** Paint only: callers supply their one real Base editor and optional Field invalid fact. */
export function setupInputVisual<Props extends ShadcnStyleProps, Exposes = Record<string, unknown>>(
  def: DefHandle<Props, Exposes>,
  state: { disabled: State<boolean>; focusVisible: State<boolean> },
  invalid?: State<boolean>,
  fieldControl = false
) {
  // The pre-scope standalone and Field Control compatibility baseline is base-nova.
  const style = setupShadcnStyleSelection(def, 'nova');
  def.feedback.style.use(tw('w-full min-w-0 border text-foreground outline-none'));
  if (!fieldControl) {
    // Existing standalone selection paint is a Proto extension, not a Base editing API.
    def.feedback.style.use(tw('selection:bg-primary selection:text-primary-foreground'));
  }
  for (const profile of SHADCN_STYLE_IDS) {
    def.rule({
      when: (w) => w.state(style).eq(profile),
      intent: (i) => i.feedback.style.use(tw(INPUT_SURFACE[profile])),
    });
    def.rule({
      when: (w) =>
        invalid !== undefined
          ? w.all(
              w.state(style).eq(profile),
              w.state(state.focusVisible).eq(true),
              w.state(invalid).eq(false)
            )
          : w.all(w.state(style).eq(profile), w.state(state.focusVisible).eq(true)),
      intent: (i) => i.feedback.style.use(tw(INPUT_FOCUS[profile])),
    });
    def.rule({
      when: (w) => w.all(w.state(style).eq(profile), w.meta('preference.viewport').eq('wide')),
      intent: (i) =>
        i.feedback.style.use(
          tw(
            profile === 'lyra'
              ? 'text-xs'
              : profile === 'mira'
                ? 'text-xs leading-relaxed'
                : 'text-sm'
          )
        ),
    });
    if (invalid !== undefined) {
      def.rule({
        when: (w) => w.all(w.state(style).eq(profile), w.state(invalid).eq(true)),
        intent: (i) => i.feedback.style.use(tw(INPUT_INVALID[profile])),
      });
      def.rule({
        when: (w) =>
          w.all(
            w.state(style).eq(profile),
            w.state(invalid).eq(true),
            w.meta('colorScheme').eq('dark')
          ),
        intent: (i) =>
          i.feedback.style.use(
            tw(
              profile === 'sera'
                ? 'border-b-destructive/50'
                : profile === 'new-york-v4'
                  ? 'ring-destructive/40'
                  : 'border-destructive/50 ring-destructive/40'
            )
          ),
      });
      if (profile === 'new-york-v4') {
        def.rule({
          when: (w) =>
            w.all(
              w.state(style).eq(profile),
              w.state(invalid).eq(true),
              w.state(state.focusVisible).eq(true)
            ),
          intent: (i) => i.feedback.style.use(tw('ring-3')),
        });
      }
    }
  }
  def.rule({
    when: (w) => w.state(state.disabled).eq(true),
    intent: (i) => i.feedback.style.use(tw('pointer-events-none cursor-not-allowed opacity-50')),
  });
  def.rule({
    when: (w) => w.state(state.focusVisible).eq(true),
    intent: (i) => i.feedback.style.use(tw('forced-colors-focus-outline')),
  });
  // Modern base Input gained placeholder presentation; it never reads host attributes as state.
  def.feedback.style.use(tw('placeholder:text-muted-foreground'));
  for (const profile of [
    'vega',
    'nova',
    'maia',
    'lyra',
    'mira',
    'luma',
    'rhea',
    'new-york-v4',
  ] as const) {
    def.rule({
      when: (w) => w.all(w.state(style).eq(profile), w.meta('colorScheme').eq('dark')),
      intent: (i) => i.feedback.style.use(tw('bg-input/30')),
    });
  }
  for (const profile of [
    'vega',
    'nova',
    'maia',
    'lyra',
    'mira',
    'luma',
    'rhea',
    'new-york-v4',
  ] as const) {
    def.rule({
      when: (w) => w.all(w.state(style).eq(profile), w.state(state.disabled).eq(true)),
      intent: (i) => i.feedback.style.use(tw('bg-input/50')),
    });
    def.rule({
      when: (w) =>
        w.all(
          w.state(style).eq(profile),
          w.state(state.disabled).eq(true),
          w.meta('colorScheme').eq('dark')
        ),
      intent: (i) => i.feedback.style.use(tw('bg-input/80')),
    });
  }
  return style;
}
