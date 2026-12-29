import { projectBase, useBaseStyles } from '../field/base-projection';
import type {
  NumberFieldControlExposes,
  NumberFieldPartProps,
} from '@proto.ui/prototypes-base/number-field';
import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asNumberFieldControl } from '@proto.ui/prototypes-base/number-field';
import { BRUTALIST_FOCUS_TOKENS } from '../style';
const prototype = definePrototype({
  name: 'brutalist-number-field-control',
  setup(def) {
    const inherited = asNumberFieldControl();
    const state = inherited.stateHandles!;
    const binding = inherited.getAsHookHandle?.('as-field-control');
    def.rule({ when: () => true, style: tw(
        'block min-h-10 min-w-0 flex-1 rounded-base border-2 border-border bg-secondary-background px-3 py-2 font-sans text-sm font-medium tabular-nums text-foreground placeholder:text-muted-foreground outline-none'
      ) });
    useBaseStyles([
    {
      when: (w) => w.state(state.focusVisible).eq(true),
      style: tw(BRUTALIST_FOCUS_TOKENS, 'forced-colors-focus-outline'),
    },
    binding && {
      when: (w) => w.state(binding.state.invalid).eq(true),
      style: tw('border-destructive ring-2 ring-destructive/40'),
    },
    {
      when: (w) => w.all(w.state(state.readOnly).eq(true), w.state(state.disabled).eq(false)),
      style: tw('bg-muted text-muted-foreground'),
    },
    {
      when: (w) => w.state(state.disabled).eq(true),
      style: tw('opacity-50 cursor-not-allowed'),
    },
    ]);
    return () => null;
  },
});

export default projectBase<NumberFieldPartProps, NumberFieldControlExposes>(prototype, asNumberFieldControl.modules);
