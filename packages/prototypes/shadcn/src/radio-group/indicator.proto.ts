import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asRadioGroupIndicator } from '@proto.ui/prototypes-base/radio-group/indicator/proto';
import type { ShadcnStyleId } from '../style-scope/ids';
import { RADIO_GROUP_VISUAL } from './visual';

const radioGroupIndicator = definePrototype({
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
  name: 'shadcn-radio-group-indicator',
  setup(def) {
    const { checked } = asRadioGroupIndicator();
    // Follow the containing styled Item rather than resolving a second profile
    // that could disagree with an explicit Item override. Missing family paint
    // retains the current base-nova compatibility surface, not a new owner.
    const item = def.context.consumeOptional(RADIO_GROUP_VISUAL);
    const style = def.derive<ShadcnStyleId>('itemStyle', (read) => {
      const visual = read.get(item);
      return visual.kind === 'some' ? visual.value.style : 'nova';
    });
    const colorScheme = def.meta.preference('preference.colorScheme');
    def.rule({
      when: () => true,
      style: tw('flex shrink-0 items-center justify-center transition-none'),
    });
    def.rule({
      when: (read) =>
        read.get(colorScheme) !== 'dark' ||
        (read.get(style) !== 'luma' && read.get(style) !== 'rhea'),
      style: tw('size-2'),
    });
    def.rule({
      when: (read) =>
        read.get(colorScheme) === 'dark' &&
        (read.get(style) === 'luma' || read.get(style) === 'rhea'),
      style: tw('size-2.5'),
    });
    def.rule({
      when: (read) => read.get(style) === 'new-york-v4',
      style: tw('text-primary'),
    });
    def.rule({
      when: (read) => read.get(style) === 'sera',
      style: tw('text-foreground'),
    });
    def.rule({
      when: (read) => read.get(style) !== 'new-york-v4' && read.get(style) !== 'sera',
      style: tw('text-primary-foreground'),
    });
    def.rule({ when: (read) => !read.get(checked), style: tw('opacity-0') });
    def.rule({ when: (read) => read.get(checked), style: tw('opacity-100') });

    // The explicit public Indicator centers the upstream dot directly. Its
    // host-neutral SVG is passive and never becomes an activation/focus target.
    return (r) => [
      r.slot(),
      r.svg.root(
        {
          viewBox: '0 0 24 24',
          'aria-hidden': 'true',
          width: '100%',
          height: '100%',
          fill: 'currentColor',
          stroke: 'none',
        },
        [r.svg.circle({ cx: 12, cy: 12, r: 12 })]
      ),
    ];
  },
});

export default radioGroupIndicator;
