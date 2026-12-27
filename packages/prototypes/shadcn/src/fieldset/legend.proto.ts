import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asFieldsetLegend } from '@proto.ui/prototypes-base/fieldset';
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
  name: 'shadcn-fieldset-legend',
  setup(def) {
    const inherited = asFieldsetLegend();
    const style = setupShadcnStyleSelection04(def, 'nova');
    const props = def.props.define({
      variant: {
        type: 'enum',
        options: ['legend', 'label'] as const,
        default: 'legend',
        empty: 'fallback',
      },
    });
    def.rule({ when: (read) => read.get(style) === 'nova', style: tw('mb-1.5 font-medium') });
    def.rule({ when: (read) => read.get(style) === 'lyra', style: tw('mb-2.5 font-medium') });
    def.rule({ when: (read) => read.get(style) === 'mira', style: tw('mb-2 font-medium') });
    def.rule({
      when: (read) => read.get(style) === 'sera',
      style: tw('mb-3 font-semibold uppercase'),
    });
    def.rule({
      when: (read) =>
        read.get(style) === 'vega' ||
        read.get(style) === 'maia' ||
        read.get(style) === 'luma' ||
        read.get(style) === 'rhea' ||
        read.get(style) === 'new-york-v4',
      style: tw('mb-3 font-medium'),
    });
    def.rule({
      when: (read) => read.get(props.variant) === 'legend' && read.get(style) === 'sera',
      style: tw('text-xs'),
    });
    def.rule({
      when: (read) =>
        read.get(props.variant) === 'legend' &&
        (read.get(style) === 'lyra' || read.get(style) === 'mira'),
      style: tw('text-sm'),
    });
    def.rule({
      when: (read) =>
        read.get(props.variant) === 'legend' &&
        (read.get(style) === 'vega' ||
          read.get(style) === 'nova' ||
          read.get(style) === 'maia' ||
          read.get(style) === 'luma' ||
          read.get(style) === 'rhea' ||
          read.get(style) === 'new-york-v4'),
      style: tw('text-base'),
    });
    def.rule({
      when: (read) => read.get(props.variant) === 'label' && read.get(style) === 'mira',
      style: tw('text-xs leading-relaxed'),
    });
    def.rule({
      when: (read) =>
        read.get(props.variant) === 'label' &&
        (read.get(style) === 'lyra' || read.get(style) === 'sera'),
      style: tw('text-xs'),
    });
    def.rule({
      when: (read) =>
        read.get(props.variant) === 'label' &&
        (read.get(style) === 'vega' ||
          read.get(style) === 'nova' ||
          read.get(style) === 'maia' ||
          read.get(style) === 'luma' ||
          read.get(style) === 'rhea' ||
          read.get(style) === 'new-york-v4'),
      style: tw('text-sm'),
    });
    def.rule({ when: (read) => read.get(inherited.disabled), style: tw('opacity-50') });
    return (r) => r.slot();
  },
});
