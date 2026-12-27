import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asFieldsetRoot } from '@proto.ui/prototypes-base/fieldset';
import { setupShadcnStyleScope04 } from '../style-scope/authoring';
import type { ShadcnStyleId } from '../style-scope/ids';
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
        gpui: 'box',
        flutter: 'box',
      },
    },
  },
  name: 'shadcn-fieldset-root',
  setup(def) {
    const inherited = asFieldsetRoot();
    const scope = setupShadcnStyleScope04(def);
    const style = def.derive<ShadcnStyleId>('fieldsetRootResolvedStyle', (read) => {
      const next = read.get(scope);
      return next === 'inherit' ? 'nova' : next;
    });
    def.rule({ when: () => true, style: tw('flex w-full min-w-0 flex-col text-foreground') });
    def.rule({
      when: (read) =>
        read.get(style) === 'nova' || read.get(style) === 'lyra' || read.get(style) === 'mira',
      style: tw('gap-4'),
    });
    def.rule({
      when: (read) =>
        read.get(style) === 'vega' ||
        read.get(style) === 'maia' ||
        read.get(style) === 'luma' ||
        read.get(style) === 'sera' ||
        read.get(style) === 'rhea' ||
        read.get(style) === 'new-york-v4',
      style: tw('gap-6'),
    });
    def.rule({ when: (read) => read.get(inherited.disabled), style: tw('cursor-not-allowed') });
    return (r) => r.slot();
  },
});
