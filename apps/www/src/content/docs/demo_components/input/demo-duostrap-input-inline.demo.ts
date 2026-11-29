import type { DemoSpec } from '@/components/PrototypePreviewer/demo-types';

export default {
  type: 'demo',
  root: {
    kind: 'box',
    className: 'flex w-full max-w-md items-start gap-2',
    children: [
      {
        kind: 'proto',
        prototypeId: 'duostrap-input-root',
        props: {
          placeholder: 'Search...',
          inputMode: 'search',
          enterKeyHint: 'search',
          ariaLabel: 'Search',
        },
      },
      {
        kind: 'proto',
        prototypeId: 'duostrap-button',
        children: ['Search'],
      },
    ],
  },
} satisfies DemoSpec;
