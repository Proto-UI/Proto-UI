import type { DemoSpec } from '@/components/PrototypePreviewer/demo-types';

export default {
  type: 'demo',
  root: {
    kind: 'box',
    className: 'flex w-full max-w-md flex-col items-start gap-2',
    children: [
      {
        kind: 'proto',
        prototypeId: 'duostrap-textarea-root',
        props: {
          placeholder: 'Type your message here.',
          ariaLabel: 'Message',
          rows: 3,
        },
      },
      {
        kind: 'proto',
        prototypeId: 'duostrap-button',
        children: ['Send message'],
      },
    ],
  },
} satisfies DemoSpec;
