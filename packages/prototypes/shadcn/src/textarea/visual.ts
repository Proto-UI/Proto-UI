import { tw, type DefHandle, type State } from '@proto.ui/core';
import type { TextareaRootStateHandles } from '@proto.ui/prototypes-base/textarea';
import { setupShadcnStyleSelection, SHADCN_STYLE_IDS, type ShadcnStyleProps } from '../style-scope';
import { TEXTAREA_FOCUS, TEXTAREA_INVALID, TEXTAREA_SURFACE } from './paint';

export const TEXTAREA_PROJECTED_STYLES = SHADCN_STYLE_IDS;

/** Same Base editor and optional Field binding; no value/focus/validation ownership here. */
export function setupTextareaVisual<
  Props extends ShadcnStyleProps,
  Exposes = Record<string, unknown>,
>(def: DefHandle<Props, Exposes>, state: TextareaRootStateHandles, invalid?: State<boolean>) {
  const style = setupShadcnStyleSelection(def, 'new-york-v4');
  def.feedback.style.use(
    tw(
      'flex field-sizing-content min-h-16 w-full border text-foreground outline-none placeholder:text-muted-foreground'
    )
  );
  for (const profile of TEXTAREA_PROJECTED_STYLES) {
    def.rule({
      when: (w) => w.state(style).eq(profile),
      intent: (i) => i.feedback.style.use(tw(TEXTAREA_SURFACE[profile])),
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
    def.rule({
      when: (w) =>
        invalid
          ? w.all(
              w.state(style).eq(profile),
              w.state(state.focusVisible).eq(true),
              w.state(invalid).eq(false)
            )
          : w.all(w.state(style).eq(profile), w.state(state.focusVisible).eq(true)),
      intent: (i) => i.feedback.style.use(tw(TEXTAREA_FOCUS[profile])),
    });
    if (invalid) {
      def.rule({
        when: (w) => w.all(w.state(style).eq(profile), w.state(invalid).eq(true)),
        intent: (i) => i.feedback.style.use(tw(TEXTAREA_INVALID[profile])),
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
    intent: (i) => i.feedback.style.use(tw('cursor-not-allowed opacity-50')),
  });
  for (const profile of ['vega', 'nova', 'lyra', 'mira', 'new-york-v4'] as const) {
    def.rule({
      when: (w) => w.all(w.state(style).eq(profile), w.meta('colorScheme').eq('dark')),
      intent: (i) => i.feedback.style.use(tw('bg-input/30')),
    });
  }
  for (const profile of ['nova', 'lyra', 'maia', 'luma', 'rhea'] as const) {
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
