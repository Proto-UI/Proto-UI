import { definePrototype, tw } from '@proto.ui/core/authoring';
import { TYPE_FOOTNOTE } from '../type-scale';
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
  name: 'liquid-glass-fieldset-description',
  setup(def) {
    const inherited = asFieldsetDescription();
    def.rule({
      when: () => true,
      style: tw(`px-4 ${TYPE_FOOTNOTE} text-muted-foreground break-words`),
    });
    def.rule({ when: (read) => read.get(inherited.disabled), style: tw('cursor-not-allowed') });
    return (r) => r.slot();
  },
});
