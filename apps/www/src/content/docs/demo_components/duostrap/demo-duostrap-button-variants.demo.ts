import type { DemoSpec } from '@/components/PrototypePreviewer/demo-types';

export default {
  type: 'demo',
  root: {
    kind: 'box',
    className: 'flex flex-wrap items-center gap-3',
    children: [
      { kind: 'proto', prototypeId: 'duostrap-button', children: ['Default'] },
      {
        kind: 'proto',
        prototypeId: 'duostrap-button',
        props: { variant: 'primary' },
        children: ['Primary'],
      },
      {
        kind: 'proto',
        prototypeId: 'duostrap-button',
        props: { variant: 'info' },
        children: ['Info'],
      },
      {
        kind: 'proto',
        prototypeId: 'duostrap-button',
        props: { variant: 'success' },
        children: ['Success'],
      },
      {
        kind: 'proto',
        prototypeId: 'duostrap-button',
        props: { variant: 'warning' },
        children: ['Warning'],
      },
      {
        kind: 'proto',
        prototypeId: 'duostrap-button',
        props: { variant: 'danger' },
        children: ['Danger'],
      },
      {
        kind: 'proto',
        prototypeId: 'duostrap-button',
        props: { variant: 'inverse' },
        children: ['Inverse'],
      },
    ],
  },
} satisfies DemoSpec;
