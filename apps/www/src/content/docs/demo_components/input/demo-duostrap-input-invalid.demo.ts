import type { DemoSpec } from '@/components/PrototypePreviewer/demo-types';

export default {
  type: 'demo',
  root: {
    kind: 'box',
    className: 'w-full max-w-sm',
    children: [
      {
        kind: 'proto',
        prototypeId: 'duostrap-field-root',
        props: {
          invalid: true,
          errors: ['Please correct the error.'],
        },
        children: [
          {
            kind: 'proto',
            prototypeId: 'duostrap-field-label',
            children: ['Input with error'],
          },
          {
            kind: 'proto',
            prototypeId: 'duostrap-field-control',
            props: {
              defaultValue: 'invalid-handle',
              placeholder: 'Username',
            },
          },
          {
            kind: 'proto',
            prototypeId: 'duostrap-field-error',
            children: ['Please correct the error.'],
          },
        ],
      },
    ],
  },
} satisfies DemoSpec;
