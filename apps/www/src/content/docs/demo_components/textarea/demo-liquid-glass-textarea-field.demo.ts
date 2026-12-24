import type { DemoSpec } from '@/components/PrototypePreviewer/demo-types';
import { groupCard, groupedPage } from '../liquid-glass/grouped-page.shared';

export default {
  type: 'demo',
  root: groupedPage(
    [
      groupCard([
        {
          kind: 'proto',
          prototypeId: 'liquid-glass-field-root',
          children: [
            {
              kind: 'proto',
              prototypeId: 'liquid-glass-field-label',
              children: ['Message'],
            },
            {
              kind: 'proto',
              prototypeId: 'liquid-glass-field-description',
              children: ['Enter your message below.'],
            },
            {
              kind: 'proto',
              prototypeId: 'liquid-glass-field-textarea',
              props: {
                placeholder: 'Type your message here.',
                rows: 4,
              },
            },
          ],
        },
      ]),
    ],
    'max-w-md'
  ),
} satisfies DemoSpec;
