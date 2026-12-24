import type { DemoSpec } from '@/components/PrototypePreviewer/demo-types';
import { groupCard, groupedPage } from '../liquid-glass/grouped-page.shared';

export default {
  type: 'demo',
  root: groupedPage(
    [
      groupCard([
        {
          kind: 'proto',
          prototypeId: 'liquid-glass-input-root',
          props: {
            placeholder: 'Enter text',
            ariaLabel: 'Text input',
          },
        },
      ]),
    ],
    'max-w-sm'
  ),
} satisfies DemoSpec;
