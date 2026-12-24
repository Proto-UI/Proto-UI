import type { DemoSpec } from '@/components/PrototypePreviewer/demo-types';
import { groupCard, groupedPage } from '../liquid-glass/grouped-page.shared';

export default {
  type: 'demo',
  root: groupedPage(
    [
      groupCard([
        {
          kind: 'box',
          className: 'flex items-center gap-3',
          children: [
            {
              kind: 'proto',
              prototypeId: 'liquid-glass-input-root',
              props: {
                placeholder: 'Search...',
                inputMode: 'search',
                enterKeyHint: 'search',
                ariaLabel: 'Search',
              },
            },
            {
              kind: 'proto',
              prototypeId: 'liquid-glass-button',
              children: ['Search'],
            },
          ],
        },
      ]),
    ],
    'max-w-md'
  ),
} satisfies DemoSpec;
