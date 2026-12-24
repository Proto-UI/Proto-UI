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
            invalid: true,
            errors: ['Please enter a valid message.'],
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
                placeholder: 'Type your message here.',
                rows: 3,
              },
            },
            {
              kind: 'proto',
              prototypeId: 'liquid-glass-field-error',
            },
          ],
        },
      ]),
    ],
    'max-w-md'
  ),
} satisfies DemoSpec;
