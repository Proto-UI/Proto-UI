import type { DemoSpec } from '@/components/PrototypePreviewer/demo-types';
import { groupCard, groupedPage } from '../liquid-glass/grouped-page.shared';

export default {
  type: 'demo',
  root: groupedPage(
    [
      groupCard([
        {
          kind: 'proto',
          prototypeId: 'liquid-glass-textarea-root',
          props: {
            placeholder: 'Type your message here.',
            ariaLabel: 'Message',
            rows: 3,
          },
        },
        {
          kind: 'box',
          className: 'flex flex-wrap items-center justify-end gap-3',
          children: [
            {
              kind: 'proto',
              prototypeId: 'liquid-glass-button',
              props: { variant: 'regular' },
              children: ['Cancel'],
            },
            {
              kind: 'proto',
              prototypeId: 'liquid-glass-button',
              props: { variant: 'prominent' },
              children: ['Send message'],
            },
          ],
        },
      ]),
    ],
    'max-w-md'
  ),
} satisfies DemoSpec;
