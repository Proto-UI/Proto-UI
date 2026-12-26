import type { DemoNode, DemoSpec } from '@/components/PrototypePreviewer/demo-types';

function row(label: string, value: string): DemoNode {
  return {
    kind: 'box',
    className: 'flex items-center justify-between gap-4 py-1',
    children: [
      {
        kind: 'proto',
        prototypeId: 'liquid-glass-text-root',
        rootTag: 'span',
        props: { size: 'sm', weight: 'medium' },
        children: [label],
      },
      {
        kind: 'proto',
        prototypeId: 'liquid-glass-text-root',
        rootTag: 'span',
        props: { size: 'sm', tone: 'muted' },
        children: [value],
      },
    ],
  };
}

export default {
  type: 'demo',
  root: {
    kind: 'box',
    className: 'w-full max-w-md',
    children: [
      {
        kind: 'proto',
        prototypeId: 'liquid-glass-surface-root',
        props: {
          variant: 'outline',
          material: 'auto',
          radius: 'default',
          elevation: 'raised',
          border: 'none',
        },
        children: [
          {
            kind: 'box',
            className: 'flex flex-col gap-2 p-4',
            children: [
              row('Item 1', 'Value 1'),
              { kind: 'proto', prototypeId: 'liquid-glass-separator-root', props: { decorative: false } },
              row('Item 2', 'Value 2'),
              { kind: 'proto', prototypeId: 'liquid-glass-separator-root', props: { decorative: false } },
              row('Item 3', 'Value 3'),
            ],
          },
        ],
      },
    ],
  },
} satisfies DemoSpec;
