import { definePrototype, tw } from '@proto.ui/core';
import {
  asFieldTextControl,
  type FieldControlProps,
  type FieldControlExposes,
} from '@proto.ui/prototypes-base/field';
import {
  FIELD,
  FIELD_DISABLED,
  FIELD_FOCUS,
  FIELD_INVALID,
  FIELD_INVALID_FOCUS,
} from '../content-surface';

export default definePrototype<FieldControlProps, FieldControlExposes>({
  name: 'liquid-glass-field-control',
  modules: asFieldTextControl.modules,
  setup(def) {
    const inherited = asFieldTextControl();
    def.feedback.style.use(tw('h-11 w-full min-w-0 px-4 py-2', FIELD));
    const state = inherited.stateHandles!;
    const binding = inherited.getAsHookHandle?.('as-field-control');
    if (!binding) throw new Error('[field-control] Base Field binding handle required.');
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
