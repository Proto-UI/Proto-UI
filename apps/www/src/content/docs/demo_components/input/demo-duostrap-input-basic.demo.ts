import type { DemoSpec } from '@/components/PrototypePreviewer/demo-types';

export default {
  type: 'demo',
  root: {
    kind: 'box',
    className: 'flex w-full max-w-sm flex-col items-start',
    children: [
      {
        kind: 'proto',
        prototypeId: 'duostrap-input-root',
        props: {
          placeholder: 'Type something...',
          ariaLabel: 'Basic input',
        },
      },
    ],
  },
} satisfies DemoSpec;
