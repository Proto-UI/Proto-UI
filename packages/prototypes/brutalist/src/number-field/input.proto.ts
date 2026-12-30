import { projectTextControl } from '../field/text-control';
import { useBaseVisual } from '../field/base-projection';
import type {
  NumberFieldInputExposes,
  NumberFieldPartProps,
} from '@proto.ui/prototypes-base/number-field';
import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asNumberFieldInput } from '@proto.ui/prototypes-base/number-field';
import { BRUTALIST_FOCUS_TOKENS } from '../style';
const prototype = definePrototype({
  name: 'brutalist-number-field-input',
  setup(def) {
    const inherited = asNumberFieldInput();
    const state = inherited.stateHandles!;
    def.rule({
      when: () => true,
      style: tw(
        'block min-h-10 min-w-0 flex-1 rounded-base border-2 border-border bg-secondary-background px-3 py-2 font-sans text-sm font-medium tabular-nums text-foreground placeholder:text-muted-foreground selection:bg-main selection:text-main-foreground outline-none'
      ),
    });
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

export default projectTextControl<NumberFieldPartProps, NumberFieldInputExposes>(
  prototype,
  asNumberFieldInput.modules
);
