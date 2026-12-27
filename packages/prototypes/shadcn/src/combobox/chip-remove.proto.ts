import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asComboboxChipRemove } from '@proto.ui/prototypes-base/combobox/chip-remove/proto';
import { setupShadcnStyleSelection04 } from '../style-scope/authoring';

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
  name: 'shadcn-combobox-chip-remove',
  setup(def) {
    const { disabled, focused, focusVisible } = asComboboxChipRemove();
    setupShadcnStyleSelection04(def, 'new-york-v4');
    def.rule({
      when: () => true,
      style: tw(
        'inline-flex size-4 items-center justify-center rounded-sm text-muted-foreground outline-none cursor-pointer transition-colors'
      ),
    });
    def.rule({
      when: (read) => read.get(focused) && !read.get(disabled),
      style: tw('bg-accent text-foreground'),
    });
    def.rule({
      when: (read) => read.get(focusVisible),
      style: tw('ring-2 ring-ring'),
    });
    def.rule({
      when: (read) => read.get(disabled),
      style: tw('pointer-events-none opacity-50'),
    });
    return (r) => r.slot();
  },
});
