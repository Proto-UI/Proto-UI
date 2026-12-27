import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asFieldsetRoot } from '@proto.ui/prototypes-base/fieldset';

/** Header, card and footer of a group. Rows draws the card, because Apple keeps both texts outside. */
export default definePrototype({
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'flex',
        vue3: 'flex',
        vue2: 'flex',
        'web-components': 'flex',
        gpui: 'row',
        flutter: 'row',
      },
    },
  },
  name: 'liquid-glass-fieldset-root',
  setup(def) {
    const inherited = asFieldsetRoot();
    def.rule({ when: () => true, style: tw('flex w-full min-w-0 flex-col gap-2 text-foreground') });
    def.rule({ when: (read) => read.get(inherited.disabled), style: tw('cursor-not-allowed') });
    return (r) => r.slot();
  },
});
