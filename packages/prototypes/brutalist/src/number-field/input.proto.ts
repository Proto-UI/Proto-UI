import { useBaseVisual } from '../field/base-projection';
import type {
  NumberFieldInputExposes,
  NumberFieldPartProps,
} from '@proto.ui/prototypes-base/number-field';
import { tw } from '@proto.ui/core';
import { definePrototype, type Prototype } from '@proto.ui/core/authoring';
import { asNumberFieldInput } from '@proto.ui/prototypes-base/number-field';
import { BRUTALIST_FOCUS_TOKENS } from '../style';
import { NUMBER_INPUT_STYLE } from './input-visual';

const prototype = definePrototype({
  name: 'brutalist-number-field-input',
  setup(def) {
    const inherited = asNumberFieldInput();
    const state = inherited.stateHandles!;
    def.rule({ when: () => true, style: NUMBER_INPUT_STYLE });
    useBaseVisual((base) => {
      base.rule({
        when: (w) => w.state(state.focusVisible).eq(true),
        intent: (i) =>
          i.feedback.style.use(tw(BRUTALIST_FOCUS_TOKENS, 'forced-colors-focus-outline')),
      });
      base.rule({
        when: (w) => w.all(w.state(state.readOnly).eq(true), w.state(state.disabled).eq(false)),
        intent: (i) => i.feedback.style.use(tw('bg-muted text-muted-foreground')),
      });
      base.rule({
        when: (w) => w.state(state.disabled).eq(true),
        intent: (i) => i.feedback.style.use(tw('opacity-50 cursor-not-allowed')),
      });
    });
    return () => null;
  },
});

export default prototype as Prototype<NumberFieldPartProps, NumberFieldInputExposes>;
