import type { DemoSpec } from '@/components/PrototypePreviewer/demo-types';
import { groupCard, groupedPage } from './demo_components/liquid-glass/grouped-page.shared';

export default {
  type: 'demo',
  root: groupedPage(
    [
      groupCard([
        {
          kind: 'proto',
          prototypeId: 'liquid-glass-label-root',
          props: { naming: true, activation: true },
          associations: { controlLabel: 'liquid-textarea-hero' },
          children: ['Message'],
        },
        {
          kind: 'proto',
          prototypeId: 'liquid-glass-textarea-root',
          props: {
            placeholder: 'Type your message here.',
            rows: 4,
          },
          associations: { controlLabel: 'liquid-textarea-hero' },
        },
      ]),
    ],
    'max-w-md'
  ),
} satisfies DemoSpec;
