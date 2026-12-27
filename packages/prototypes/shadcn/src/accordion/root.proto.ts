import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asAccordionRoot } from '@proto.ui/prototypes-base/accordion';
import { setupShadcnStyleScope04 } from '../style-scope/authoring';

// shadcn-ui/ui@3d98900e: apps/v4/registry/styles/style-*.css, .cn-accordion*, and the
// independent new-york-v4/ui/accordion.tsx. Nova is the compatibility recipe of all five parts.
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
  name: 'shadcn-accordion-root',
  setup(def) {
    const { orientation, direction } = asAccordionRoot();
    const scope = setupShadcnStyleScope04(def);
    const style = def.derive('style', (read) =>
      read.get(scope) === 'inherit' ? 'nova' : read.get(scope)
    );
    def.rule({ when: () => true, style: tw('flex w-full min-w-0 text-foreground') });
    def.rule({
      when: (read) => read.get(orientation) === 'horizontal',
      style: tw('flex-row flex-wrap'),
    });
    def.rule({ when: (read) => read.get(orientation) === 'vertical', style: tw('flex-col') });
    def.rule({ when: (read) => read.get(direction) === 'rtl', style: tw('direction-rtl') });
    def.rule({
      when: (read) =>
        read.get(style) === 'maia' || read.get(style) === 'luma' || read.get(style) === 'rhea',
      style: tw('rounded-[var(--pui-radius-2xl)] border border-border overflow-hidden'),
    });
    def.rule({
      when: (read) => read.get(style) === 'mira',
      style: tw('rounded-md border border-border overflow-hidden'),
    });
    return (r) => r.slot();
  },
});
