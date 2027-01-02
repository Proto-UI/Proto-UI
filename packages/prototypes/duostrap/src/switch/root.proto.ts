import { definePrototype, tw } from '@proto.ui/core/authoring';
import { paintSwitchSurface } from './root-visual';
import { asSwitchRoot } from '@proto.ui/prototypes-base/switch/root/proto';

// Independently expressed Duostrap design-language projection.
// Base retains all semantics; source attribution: ../../THIRD_PARTY_NOTICES.md.
// Extension: core Duostrap does not supply a Switch component.
const switchRoot = definePrototype({
  name: 'duostrap-switch-root',
  setup(def) {
    const { percentage, hovered, pressed, disabled, focusVisible } = asSwitchRoot();

    paintSwitchSurface(def, percentage, hovered, pressed, disabled);
    def.rule({
      when: (read) => read.get(focusVisible),
      style: tw(
        'outline-none border-[rgb(82_168_236/80%)] ring-2 ring-ring ring-offset-2 ring-offset-background forced-colors-focus-outline'
      ),
    });
    def.rule({
      when: (read) => read.get(disabled),
      style: tw('opacity-65 cursor-not-allowed'),
    });

    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default switchRoot;
