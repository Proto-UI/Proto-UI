import { projectBase, useBaseStyles } from './base-projection';
import { definePrototype, tw } from '@proto.ui/core/authoring';
import {
  asFieldTextControl,
  type FieldControlProps,
  type FieldControlExposes,
} from '@proto.ui/prototypes-base/field';

const prototype = definePrototype({
  name: 'brutalist-field-control',
  setup(def) {
    const inherited = asFieldTextControl();
    def.rule({ when: () => true, style: tw(
        'h-10 w-full min-w-0 rounded-base border-2 border-border bg-secondary-background px-3 py-2 font-sans text-sm font-medium text-foreground placeholder:text-muted-foreground outline-none'
      ) });
    const state = inherited.stateHandles!;
    const binding = inherited.getAsHookHandle?.('as-field-control');
    if (!binding) throw new Error('[field-control] Base Field binding handle required.');
    useBaseStyles([
    {
      when: (w) => w.state(state.focusVisible).eq(true),
      style: tw('forced-colors-focus-outline ring-2 ring-ring ring-offset-2 ring-offset-background'),
    },
    {
      when: (w) => w.state(state.readOnly).eq(true),
      style: tw('bg-muted'),
    },
    {
      when: (w) => w.state(state.disabled).eq(true),
      style: tw('opacity-50 cursor-not-allowed'),
    },
    {
      when: (w) => w.state(binding.state.invalid).eq(true),
      style: tw('border-2 border-destructive'),
    },
    ]);
    return () => null;
  },
});

export default projectBase<FieldControlProps, FieldControlExposes>(prototype, asFieldTextControl.modules);
