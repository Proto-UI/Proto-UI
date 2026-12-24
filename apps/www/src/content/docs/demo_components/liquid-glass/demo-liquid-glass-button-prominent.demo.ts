import type { DemoSpec } from '@/components/PrototypePreviewer/demo-types';

export default {
  type: 'demo',
  root: {
    kind: 'box',
    className: 'flex flex-wrap items-center justify-center gap-4 liquid-functional-demo',
    children: [
      {
        kind: 'proto',
        prototypeId: 'liquid-glass-button',
        props: { size: 'lg' },
        children: ['Cancel'],
      },
      {
        kind: 'proto',
        prototypeId: 'liquid-glass-button',
        props: { size: 'lg', variant: 'prominent' },
        children: ['Continue'],
      },
    ],
  },
} satisfies DemoSpec;
