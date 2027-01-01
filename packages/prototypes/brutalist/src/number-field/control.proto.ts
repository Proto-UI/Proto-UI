import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asNumberFieldControl } from '@proto.ui/prototypes-base/number-field/control/proto';
import { BRUTALIST_FOCUS_TOKENS } from '../style';

export default definePrototype({
  name: 'brutalist-number-field-control',
  setup(def) {
    const { disabled, readOnly, focusVisible, invalid } = asNumberFieldControl();
    def.rule({
      when: () => true,
      style: tw(
        'block min-h-10 min-w-0 flex-1 rounded-base border-2 border-border bg-secondary-background px-3 py-2 font-sans text-sm font-medium tabular-nums text-foreground placeholder:text-muted-foreground outline-none'
      ),
    });
    def.rule({
      when: (read) => read.get(focusVisible),
      style: tw(BRUTALIST_FOCUS_TOKENS, 'forced-colors-focus-outline'),
    });
    def.rule({
      when: (read) => read.get(invalid),
      style: tw('border-destructive ring-2 ring-destructive/40'),
    });
    def.rule({
      when: (read) => read.get(readOnly) && !read.get(disabled),
      style: tw('bg-muted text-muted-foreground'),
    });
    def.rule({
      when: (read) => read.get(disabled),
      style: tw('opacity-50 cursor-not-allowed'),
    });
    return (r) => r.nativeControl();
  },
});
