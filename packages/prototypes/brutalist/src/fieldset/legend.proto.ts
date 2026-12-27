import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asFieldsetLegend } from '@proto.ui/prototypes-base/fieldset';
import type { FieldsetPartProps } from '@proto.ui/prototypes-base/fieldset';

export type BrutalistFieldsetLegendProps = FieldsetPartProps & { variant?: 'legend' | 'label' };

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
  name: 'brutalist-fieldset-legend',
  setup(def) {
    const inherited = asFieldsetLegend();
    const props = def.props.define({
      variant: {
        type: 'enum',
        options: ['legend', 'label'] as const,
        default: 'legend',
        empty: 'fallback',
      },
    });
    def.rule({ when: () => true, style: tw('mb-1.5 font-heading font-bold text-foreground') });
    def.rule({ when: (read) => read.get(props.variant) === 'legend', style: tw('text-base') });
    def.rule({ when: (read) => read.get(props.variant) === 'label', style: tw('text-sm') });
    def.rule({ when: (read) => read.get(inherited.disabled), style: tw('opacity-50') });
    return (r) => r.slot();
  },
});
