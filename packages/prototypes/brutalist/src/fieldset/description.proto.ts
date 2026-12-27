import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asFieldsetDescription } from '@proto.ui/prototypes-base/fieldset';

export default definePrototype({
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'block',
        vue3: 'block',
        vue2: 'block',
        'web-components': 'block',
        gpui: 'box',
        flutter: 'box',
      },
    },
  },
  name: 'brutalist-fieldset-description',
  setup(def) {
    const inherited = asFieldsetDescription();
    def.rule({
      when: () => true,
      style: tw(
        'text-left font-sans text-sm font-medium leading-normal text-foreground break-words'
      ),
    });
    def.rule({ when: (read) => read.get(inherited.disabled), style: tw('opacity-50') });
    return (r) => r.slot();
  },
});
