import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asFieldsetDescription } from '@proto.ui/prototypes-base/fieldset';
import { setupShadcnStyleSelection04 } from '../style-scope/authoring';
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
  name: 'shadcn-fieldset-description',
  setup(def) {
    const inherited = asFieldsetDescription();
    const style = setupShadcnStyleSelection04(def, 'nova');
    def.rule({
      when: () => true,
      style: tw('block break-words font-normal leading-normal text-muted-foreground'),
    });
    def.rule({ when: (read) => read.get(style) === 'mira', style: tw('text-xs leading-relaxed') });
    def.rule({ when: (read) => read.get(style) === 'lyra', style: tw('text-xs') });
    def.rule({
      when: (read) =>
        read.get(style) === 'vega' ||
        read.get(style) === 'nova' ||
        read.get(style) === 'maia' ||
        read.get(style) === 'luma' ||
        read.get(style) === 'sera' ||
        read.get(style) === 'rhea' ||
        read.get(style) === 'new-york-v4',
      style: tw('text-sm'),
    });
    def.rule({ when: (read) => read.get(inherited.disabled), style: tw('opacity-50') });
    return (r) => r.slot();
  },
});
