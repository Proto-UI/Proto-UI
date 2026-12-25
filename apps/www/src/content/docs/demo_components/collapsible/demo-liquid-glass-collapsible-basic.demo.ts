import type { DemoSpec } from '@/components/PrototypePreviewer/demo-types';
import { groupedPage } from '../liquid-glass/grouped-page.shared';
import { disclosure } from './liquid-glass-collapsible.shared';

export default {
  type: 'demo',
  root: groupedPage([
    disclosure('Order details', ['Two pairs of headphones, shipped to 100 Market St.'], {
      props: { defaultOpen: true },
    }),
  ]),
} satisfies DemoSpec;
