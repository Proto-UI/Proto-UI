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
          props: {
            disabled: true,
          },
          children: [
            {
              kind: 'proto',
              prototypeId: 'liquid-glass-field-label',
              children: ['Message'],
            },
            {
              kind: 'proto',
              prototypeId: 'liquid-glass-field-textarea',
              props: {
                defaultValue: 'This message is archived and cannot be edited.',
                rows: 3,
              },
            },
          ],
        },
      ]),
    ],
    'max-w-md'
  ),
} satisfies DemoSpec;
