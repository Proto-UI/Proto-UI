import type { DemoNode, DemoSpec } from '@/components/PrototypePreviewer/demo-types';
import { withShadcnRheaDemo } from '../../shadcn-demo-style';

const PROFILES = [
  { id: 'rhea', label: 'Rhea (default docs)', value: 64, valueText: '64%' },
  { id: 'luma', label: 'Luma', value: 64, valueText: '64%' },
  { id: 'lyra', label: 'Lyra', value: 64, valueText: '64%' },
  { id: 'sera', label: 'Sera', value: 64, valueText: '64%' },
] as const;

function profileMeter(profile: (typeof PROFILES)[number], index: number): DemoNode {
  return {
    kind: 'proto',
    prototypeId: 'shadcn-style-scope',
    ref: index === 0 ? 'selectedScope' : undefined,
    className: 'contents',
    props: { styleProfile: profile.id },
    children: [
      {
        kind: 'proto',
        prototypeId: 'shadcn-meter-root',
        props: {
          value: profile.value,
          min: 0,
          max: 100,
          low: 70,
          high: 90,
          optimum: 20,
          valueText: profile.valueText,
        },
        children: [
          {
            kind: 'box',
            className: 'flex w-full items-center justify-between gap-2',
            children: [
              {
                kind: 'proto',
                prototypeId: 'shadcn-meter-label',
                children:
                  index === 0
                    ? [
                        {
                          kind: 'box',
                          tag: 'span',
                          ref: 'selectedLabel',
                          children: [profile.label],
                        },
                      ]
                    : [profile.label],
              },
              { kind: 'proto', prototypeId: 'shadcn-meter-value' },
            ],
          },
          {
            kind: 'proto',
            prototypeId: 'shadcn-meter-track',
            children: [{ kind: 'proto', prototypeId: 'shadcn-meter-indicator' }],
          },
        ],
      },
    ],
  };
}

const demo: DemoSpec = {
  type: 'demo',
  root: {
    kind: 'box',
    className: 'mx-auto grid w-full max-w-md min-w-0 gap-5 p-4',
    children: PROFILES.map(profileMeter),
  },
  setup({ refs, api, onStyleProfile }) {
    onStyleProfile?.((styleProfile) => {
      api.setProps('selectedScope', { styleProfile });
      refs.selectedLabel.textContent = styleProfile;
    });
  },
};

export default withShadcnRheaDemo(demo);
