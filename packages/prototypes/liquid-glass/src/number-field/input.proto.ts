import type {
  NumberFieldInputExposes,
  NumberFieldPartProps,
} from '@proto.ui/prototypes-base/number-field';
import { definePrototype, tw } from '@proto.ui/core';
import { asNumberFieldInput } from '@proto.ui/prototypes-base/number-field';
import { FIELD, FIELD_DISABLED, FIELD_FOCUS, FIELD_STRONG } from '../content-surface';
export default definePrototype<NumberFieldPartProps, NumberFieldInputExposes>({
  name: 'liquid-glass-number-field-input',
  modules: asNumberFieldInput.modules,
  setup(def) {
    const inherited = asNumberFieldInput();
    const state = inherited.stateHandles!;
    def.feedback.style.use(
      tw('block min-h-[34px] w-full min-w-0 flex-1 font-sans tabular-nums', FIELD)
    );
    def.rule({
      when: (w) => w.meta('preference.contrast').eq('more'),
      intent: (i) => i.feedback.style.use(tw(FIELD_STRONG)),
    });
    def.rule({
      when: (w) => w.state(state.focusVisible).eq(true),
      intent: (i) => i.feedback.style.use(tw(FIELD_FOCUS)),
    });
    def.rule({
      when: (w) => w.state(state.disabled).eq(true),
      intent: (i) => i.feedback.style.use(tw(FIELD_DISABLED)),
    });
    return inherited.render;
  },
});
