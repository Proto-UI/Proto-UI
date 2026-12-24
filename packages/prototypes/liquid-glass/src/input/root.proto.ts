import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asInputRoot } from '@proto.ui/prototypes-base/input/root/proto';
import { FIELD, FIELD_DISABLED, FIELD_FOCUS } from '../content-surface';

const inputRoot = definePrototype({
  name: 'liquid-glass-input-root',
  setup(def) {
    const { disabled, focusVisible } = asInputRoot();
    def.rule({
      when: () => true,
      style: tw('block h-11 w-full min-w-0 px-4 py-2', FIELD),
    });
    def.rule({ when: (r) => r.get(focusVisible), style: tw(FIELD_FOCUS) });
    def.rule({ when: (r) => r.get(disabled), style: tw(FIELD_DISABLED) });
    // Preserve Base's single host-owned physical editor.
    return (r) => r.nativeControl();
  },
});

export default inputRoot;
