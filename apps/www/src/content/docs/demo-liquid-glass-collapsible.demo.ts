import type { DemoSpec } from '@/components/PrototypePreviewer/demo-types';
import { disclosure } from './demo_components/collapsible/liquid-glass-collapsible.shared';
import { groupedPage } from './demo_components/liquid-glass/grouped-page.shared';

type OpenRequest = { open: boolean; reason: 'pointer' | 'keyboard' | 'programmatic' };

export default {
  type: 'demo',
  root: groupedPage([
    disclosure('Shipping', ['100 Market St, San Francisco. Arrives on Friday.'], {
      ref: 'uncontrolled',
    }),
    disclosure('Order summary', ['Two pairs of headphones, $398.00.'], {
      ref: 'retained',
      props: { defaultOpen: true },
      keepMounted: true,
    }),
    disclosure('Warranty', ['Two years, included with this order.'], {
      ref: 'disabled',
      props: { defaultOpen: true, disabled: true },
    }),
    disclosure('Invoice', ['Paid with a card ending in 4242.'], {
      ref: 'controlled',
      props: { open: false },
    }),
    {
      kind: 'box',
      className: 'flex items-center justify-between gap-3 px-4',
      children: [
        {
          kind: 'box',
          ref: 'requestStatus',
          attrs: { 'aria-live': 'polite' },
          className: 'text-[13px] leading-[18px] text-muted-foreground',
          children: ['Invoice opens only after you accept.'],
        },
        {
          kind: 'proto',
          prototypeId: 'liquid-glass-button',
          ref: 'accept',
          props: {},
          children: ['Accept'],
        },
      ],
    },
  ]),
  setup({ refs, api }) {
    let open = false;
    let pending: OpenRequest | null = null;
    const propose = (request: OpenRequest) => {
      pending = request;
      refs.requestStatus.textContent = `Asked to ${request.open ? 'open' : 'close'} the invoice. Accept?`;
    };
    const setControlledProps = () => api.setProps('controlled', { open, onOpenChange: propose });
    const accept = () => {
      if (!pending) return;
      open = pending.open;
      pending = null;
      setControlledProps();
      refs.requestStatus.textContent = `The invoice is ${open ? 'open' : 'closed'}.`;
    };
    setControlledProps();
    api.setProps('accept', { onClick: accept });
  },
} satisfies DemoSpec;
