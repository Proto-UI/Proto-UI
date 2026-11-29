import type { DemoSpec } from '@/components/PrototypePreviewer/demo-types';

export default {
  type: 'demo',
  root: {
    kind: 'box',
    className: 'flex items-center justify-center p-4',
    children: [
      {
        kind: 'proto',
        prototypeId: 'duostrap-toggle-group-root',
        props: {
          disabled: true,
          defaultValue: ['bold'],
          a11yLabel: 'Disabled formatting controls',
        },
        children: [
          {
            kind: 'proto',
            prototypeId: 'duostrap-toggle-group-item',
            props: { value: 'bold' },
            children: ['Bold'],
          },
          {
            kind: 'proto',
            prototypeId: 'duostrap-toggle-group-item',
            props: { value: 'italic' },
            children: ['Italic'],
          },
          {
            kind: 'proto',
            prototypeId: 'duostrap-toggle-group-item',
            props: { value: 'underline' },
            children: ['Underline'],
          },
        ],
      },
    ],
  },
} satisfies DemoSpec;
