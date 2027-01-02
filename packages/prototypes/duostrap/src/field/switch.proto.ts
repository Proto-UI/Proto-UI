import { definePrototype, tw } from '@proto.ui/core/authoring';
import { paintSwitchSurface } from '../switch/root-visual';
import { asFieldSwitch } from '@proto.ui/prototypes-base/field/switch/proto';

// Field owns the checked value, validity and label relationship; retain a single target for its thumb.
const fieldSwitch = definePrototype({
  name: 'duostrap-field-switch',
  setup(def) {
    const { percentage, hovered, pressed, disabled, focusVisible, invalid } = asFieldSwitch();

    paintSwitchSurface(def, percentage, hovered, pressed, disabled);
    def.rule({
      when: (read) => read.get(focusVisible) && !read.get(invalid),
      style: tw(
        'outline-none border-[rgb(82_168_236/80%)] ring-2 ring-ring ring-offset-2 ring-offset-background forced-colors-focus-outline'
      ),
    });
    def.rule({
      when: (read) => read.get(disabled),
      style: tw('opacity-65 cursor-not-allowed'),
    });

    def.rule({
      when: (r) => r.get(invalid) && !r.get(focusVisible),
      style: tw('border-destructive ring-2 ring-destructive'),
    });
    def.rule({
      when: (r) => r.get(invalid) && r.get(focusVisible),
      style: tw(
        'border-destructive outline-none ring-2 ring-destructive ring-offset-2 ring-offset-background forced-colors-focus-outline'
      ),
    });

    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default fieldSwitch;
