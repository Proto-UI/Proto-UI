import { definePrototype, tw } from '@proto.ui/core/authoring';
import { TYPE_HEADLINE, TYPE_SUBHEAD } from '../type-scale';
import { asFieldsetLegend } from '@proto.ui/prototypes-base/fieldset';
import type { FieldsetPartProps } from '@proto.ui/prototypes-base/fieldset';
export type LiquidGlassFieldsetLegendProps = FieldsetPartProps & { variant?: 'legend' | 'label' };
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
  name: 'liquid-glass-fieldset-legend',
  setup(def) {
    asFieldsetLegend();
    const props = def.props.define({
      variant: {
        type: 'enum',
        options: ['legend', 'label'] as const,
        default: 'legend',
        empty: 'fallback',
      },
    });
    def.rule({ when: () => true, style: tw('px-4 text-muted-foreground') });
    def.rule({ when: (read) => read.get(props.variant) === 'legend', style: tw(TYPE_HEADLINE) });
    def.rule({
      when: (read) => read.get(props.variant) === 'label',
      style: tw(`${TYPE_SUBHEAD} font-semibold`),
    });
    return (r) => r.slot();
  },
});
