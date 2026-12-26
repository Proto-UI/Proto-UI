import type { DemoSpec } from '@/components/PrototypePreviewer/demo-types';

export default {
  type: 'demo',
  root: {
    kind: 'box',
    className: 'w-fit',
    children: [
      {
        kind: 'proto',
        prototypeId: 'liquid-glass-surface-root',
        props: {
          variant: 'outline',
          material: 'auto',
          radius: 'full',
          border: 'none',
        },
        children: [
          {
            kind: 'box',
            className: 'flex h-10 items-center px-4 py-2',
            children: [
              {
                kind: 'proto',
                prototypeId: 'liquid-glass-text-root',
                rootTag: 'span',
                props: { size: 'sm', weight: 'medium' },
                children: ['Blog'],
              },
              {
                kind: 'proto',
                prototypeId: 'liquid-glass-separator-root',
                className: 'mx-3.5',
                props: { orientation: 'vertical' },
              },
              {
                kind: 'proto',
                prototypeId: 'liquid-glass-text-root',
                rootTag: 'span',
                props: { size: 'sm', weight: 'medium' },
                children: ['Docs'],
              },
              {
                kind: 'proto',
                prototypeId: 'liquid-glass-separator-root',
                className: 'mx-3.5',
                props: { orientation: 'vertical' },
              },
              {
                kind: 'proto',
                prototypeId: 'liquid-glass-text-root',
                rootTag: 'span',
                props: { size: 'sm', weight: 'medium' },
                children: ['Source'],
              },
            ],
          },
        ],
      },
    ],
  },
} satisfies DemoSpec;
