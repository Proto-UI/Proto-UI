import type { DemoSpec } from '@/components/PrototypePreviewer/demo-types';
import { groupedPage } from '../liquid-glass/grouped-page.shared';
import { disclosure } from './liquid-glass-collapsible.shared';

type OpenRequest = { open: boolean; reason: 'pointer' | 'keyboard' | 'programmatic' };

export default {
  type: 'demo',
  root: groupedPage([
    disclosure('Transparency', ['Text on glass takes a stronger colour.'], {
      ref: 'root',
      props: { open: false },
    }),
    {
      kind: 'box',
      className: 'flex items-center justify-between gap-3 px-4',
      children: [
        {
          kind: 'box',
          ref: 'status',
          attrs: { 'aria-live': 'polite' },
          className: 'text-[13px] leading-[18px] text-muted-foreground',
          children: ['Closed'],
        },
        {
          kind: 'proto',
          prototypeId: 'liquid-glass-button',
          ref: 'externalToggle',
          props: { variant: 'regular' },
          children: ['Open'],
        },
      ],
    },
  ]),
  setup({ refs, api }) {
    const sync = (open: boolean) => {
      api.setProps('root', { open, onOpenChange: (request: OpenRequest) => sync(request.open) });
      refs.status.textContent = open ? 'Open' : 'Closed';
      refs.externalToggle.textContent = open ? 'Close' : 'Open';
      api.setProps('externalToggle', { variant: 'regular', onClick: () => sync(!open) });
    };
    sync(false);
  },
} satisfies DemoSpec;
