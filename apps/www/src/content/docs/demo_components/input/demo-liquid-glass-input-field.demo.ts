import type { DemoSpec } from '@/components/PrototypePreviewer/demo-types';
import { groupCard, groupedPage } from '../liquid-glass/grouped-page.shared';

export default {
  type: 'demo',
  root: groupedPage(
    [
      groupCard([
        {
          kind: 'box',
          className: 'grid min-w-0 gap-2',
          children: [
            {
              kind: 'proto',
              prototypeId: 'liquid-glass-field-root',
              children: [
                {
                  kind: 'proto',
                  prototypeId: 'liquid-glass-field-label',
                  children: ['Username'],
                },
                {
                  kind: 'proto',
                  prototypeId: 'liquid-glass-field-control',
                  props: {
                    placeholder: 'Enter your username',
                    autoComplete: 'username',
                  },
                },
                {
                  kind: 'proto',
                  prototypeId: 'liquid-glass-field-description',
                  children: ['Choose a unique username for your account.'],
                },
              ],
            },
          ],
        },
      ]),
    ],
    'max-w-md'
  ),
} satisfies DemoSpec;
