import { definePrototype, tw } from '@proto.ui/core';
import {
  asFieldTextarea,
  type FieldTextareaExposes,
  type FieldTextareaProps,
} from '@proto.ui/prototypes-base/field';
import {
  FIELD,
  FIELD_DISABLED,
  FIELD_FOCUS,
  FIELD_INVALID,
  FIELD_INVALID_FOCUS,
  FIELD_STRONG,
} from '../content-surface';

export type LiquidGlassFieldTextareaProps = FieldTextareaProps;
export type LiquidGlassFieldTextareaExposes = FieldTextareaExposes;

// Match the public Field-bound entry, not an ordinary Textarea plus a second
// bridge. Base retains optional Field policy, canonical reporting and exact
// label/description/error relationships on the same physical editor.
export default definePrototype<LiquidGlassFieldTextareaProps, LiquidGlassFieldTextareaExposes>({
  name: 'liquid-glass-field-textarea',
  modules: asFieldTextarea.modules,
  setup(def) {
    const inherited = asFieldTextarea();
    const state = inherited.stateHandles;
    const binding = inherited.getAsHookHandle!('as-optional-field-control');
    if (!state || !binding)
      throw new Error('[liquid-glass-field-textarea] Base Textarea and Field facts are required.');
    def.feedback.style.use(tw('block min-h-24 w-full min-w-0 resize-y', FIELD));
    def.rule({
      when: (w) => w.meta('preference.contrast').eq('more'),
      intent: (i) => i.feedback.style.use(tw(FIELD_STRONG)),
    });
    def.rule({
      when: (w) =>
        w.all(w.state(state.focusVisible).eq(true), w.state(binding.state.invalid).eq(false)),
      intent: (i) => i.feedback.style.use(tw(FIELD_FOCUS)),
    });
    def.rule({
      when: (w) =>
        w.all(w.state(state.focusVisible).eq(false), w.state(binding.state.invalid).eq(true)),
      intent: (i) => i.feedback.style.use(tw(FIELD_INVALID)),
    });
    def.rule({
      when: (w) =>
        w.all(w.state(state.focusVisible).eq(true), w.state(binding.state.invalid).eq(true)),
      intent: (i) => i.feedback.style.use(tw(FIELD_INVALID_FOCUS)),
    });
    def.rule({
      when: (w) => w.state(state.disabled).eq(true),
      intent: (i) => i.feedback.style.use(tw(FIELD_DISABLED)),
    });
    return inherited.render;
  },
});
