import { useBaseVisual } from '../field/base-projection';
import type {
  NumberFieldControlExposes,
  NumberFieldPartProps,
} from '@proto.ui/prototypes-base/number-field';
import { tw } from '@proto.ui/core';
import { definePrototype, type Prototype } from '@proto.ui/core/authoring';
import { asNumberFieldControl } from '@proto.ui/prototypes-base/number-field';
import { BRUTALIST_FOCUS_TOKENS } from '../style';
import { NUMBER_CONTROL_STYLE } from './input-visual';

const prototype = definePrototype({
  name: 'brutalist-number-field-control',
  setup(def) {
    const inherited = asNumberFieldControl();
    const state = inherited.stateHandles!;
    const binding = inherited.getAsHookHandle?.('as-field-control');
    def.rule({ when: () => true, style: NUMBER_CONTROL_STYLE });
    useBaseVisual((base) => {
      base.rule({
        when: (w) => w.state(state.focusVisible).eq(true),
        intent: (i) =>
          i.feedback.style.use(tw(BRUTALIST_FOCUS_TOKENS, 'forced-colors-focus-outline')),
      });
      if (typeof binding !== 'undefined') {
        base.rule({
          when: (w) => w.state(binding.state.invalid).eq(true),
          intent: (i) => i.feedback.style.use(tw('border-destructive ring-2 ring-destructive/40')),
        });
      }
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

export default prototype as Prototype<NumberFieldPartProps, NumberFieldControlExposes>;
