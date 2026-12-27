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
  name: 'duostrap-fieldset-description',
  setup(def) {
    const inherited = asFieldsetDescription();
    def.rule({
      when: () => true,
      style: tw(
        'block mb-[10px] text-[14px] font-normal leading-[20px] text-muted-foreground break-words'
      ),
    });
    def.rule({ when: (read) => read.get(inherited.disabled), style: tw('opacity-50') });
    return (r) => r.slot();
  },
});
