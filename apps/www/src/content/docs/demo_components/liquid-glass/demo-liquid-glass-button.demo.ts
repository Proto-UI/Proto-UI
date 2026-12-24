import type { DemoSpec } from '@/components/PrototypePreviewer/demo-types';
export default {
  type: 'demo',
  root: {
    kind: 'box',
    className: 'flex flex-col items-center gap-4 liquid-functional-demo',
    children: [
      {
        kind: 'box',
        className: 'flex flex-wrap items-center justify-center gap-4',
        children: [
          {
            kind: 'proto',
            prototypeId: 'liquid-glass-button',
            ref: 'action',
            props: { size: 'lg' },
            children: ['Back'],
          },
          {
            kind: 'proto',
            prototypeId: 'liquid-glass-button',
            props: { variant: 'prominent', size: 'lg' },
            children: ['Continue'],
          },
          {
            kind: 'proto',
            prototypeId: 'liquid-glass-button',
            props: { size: 'lg', disabled: true },
            children: ['Unavailable'],
          },
        ],
      },
      {
        kind: 'box',
        ref: 'count',
        attrs: { role: 'status', 'aria-live': 'polite' },
        children: ['0 activations'],
      },
    ],
  },
  setup({ refs, api }) {
    let count = 0;
    const update = () => {
      refs.count.textContent = `${++count} activations`;
    };
    api.setProps('action', { size: 'lg', onClick: update });
  },
} satisfies DemoSpec;
