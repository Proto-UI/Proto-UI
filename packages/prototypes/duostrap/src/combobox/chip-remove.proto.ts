import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asComboboxChipRemove } from '@proto.ui/prototypes-base/combobox/chip-remove/proto';

export default definePrototype({
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'inline-flex',
        vue3: 'inline-flex',
        vue2: 'inline-flex',
        'web-components': 'inline-flex',
        gpui: 'row',
        flutter: 'row',
      },
    },
  },
  name: 'duostrap-combobox-chip-remove',
  setup(def) {
    const { disabled, focusVisible } = asComboboxChipRemove();
    def.rule({
      when: () => true,
      style: tw(
        'inline-flex size-4 items-center justify-center rounded-[2px] text-white outline-none cursor-pointer'
      ),
    });
    def.rule({
      when: (read) => read.get(focusVisible),
      style: tw('ring-2 ring-ring'),
    });
    def.rule({
      when: (read) => read.get(disabled),
      style: tw('opacity-50 pointer-events-none'),
    });
    return (r) => r.slot();
  },
});
