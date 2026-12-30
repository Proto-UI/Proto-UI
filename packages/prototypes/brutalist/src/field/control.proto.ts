import { useBaseVisual } from './base-projection';
import { tw } from '@proto.ui/core';
import { definePrototype, tw as authoringTw, type Prototype } from '@proto.ui/core/authoring';
import {
  asFieldTextControl,
  type FieldControlProps,
  type FieldControlExposes,
} from '@proto.ui/prototypes-base/field';

const prototype = definePrototype({
  name: 'brutalist-field-control',
  setup(def) {
    const inherited = asFieldTextControl();
    def.rule({
      when: () => true,
      style: authoringTw(
        'h-10 w-full min-w-0 rounded-base border-2 border-border bg-secondary-background px-3 py-2 font-sans text-sm font-medium text-foreground placeholder:text-muted-foreground outline-none'
      ),
    });
    const state = inherited.stateHandles!;
    const binding = inherited.getAsHookHandle?.('as-field-control');
    if (typeof binding === 'undefined')
      throw new Error('[field-control] Base Field binding handle required.');
    useBaseVisual((base) => {
      base.rule({
        when: (w) => w.state(state.focusVisible).eq(true),
        intent: (i) =>
          i.feedback.style.use(
            tw('forced-colors-focus-outline ring-2 ring-ring ring-offset-2 ring-offset-background')
          ),
      });
      base.rule({
        when: (w) => w.state(state.readOnly).eq(true),
        intent: (i) => i.feedback.style.use(tw('bg-muted')),
      });
      base.rule({
        when: (w) => w.state(state.disabled).eq(true),
        intent: (i) => i.feedback.style.use(tw('opacity-50 cursor-not-allowed')),
      });
      base.rule({
        when: (w) => w.state(binding.state.invalid).eq(true),
        intent: (i) => i.feedback.style.use(tw('border-2 border-destructive')),
      });
    });
    return () => null;
  },
});

export default prototype as Prototype<FieldControlProps, FieldControlExposes>;
