import type { DemoSpec } from '@/components/PrototypePreviewer/demo-types';

export default {
  type: 'demo',
  root: {
    kind: 'box',
    className: 'flex flex-col items-center gap-4',
    children: [
      {
        kind: 'proto',
        prototypeId: 'liquid-glass-toggle-group-root',
        props: { defaultValue: ['week'], a11yLabel: 'Calendar range' },
        children: [
          { kind: 'proto', prototypeId: 'liquid-glass-toggle-group-indicator' },
          {
            kind: 'proto',
            prototypeId: 'liquid-glass-toggle-group-item',
            props: { value: 'day' },
            children: ['Day'],
          },
          {
            kind: 'proto',
            prototypeId: 'liquid-glass-toggle-group-item',
            props: { value: 'week' },
            children: ['Week'],
          },
          {
            kind: 'proto',
            prototypeId: 'liquid-glass-toggle-group-item',
            props: { value: 'month' },
            children: ['Month'],
          },
        ],
      },
      {
        kind: 'proto',
        prototypeId: 'liquid-glass-toggle-group-root',
        props: {
          multiple: true,
          defaultValue: ['bold'],
          a11yLabel: 'Text formatting',
        },
        children: [
          {
            kind: 'proto',
            prototypeId: 'liquid-glass-toggle-group-item',
            props: { value: 'bold' },
            children: [
              {
                kind: 'proto',
                prototypeId: 'lucide-bold-icon',
                className: 'inline-flex size-4 shrink-0 pointer-events-none',
                props: { size: 16 },
              },
              { kind: 'box', tag: 'span', className: 'sr-only', children: ['Toggle bold'] },
            ],
          },
          {
            kind: 'proto',
            prototypeId: 'liquid-glass-toggle-group-item',
            props: { value: 'italic' },
            children: [
              {
                kind: 'proto',
                prototypeId: 'lucide-italic-icon',
                className: 'inline-flex size-4 shrink-0 pointer-events-none',
                props: { size: 16 },
              },
              { kind: 'box', tag: 'span', className: 'sr-only', children: ['Toggle italic'] },
            ],
          },
          {
            kind: 'proto',
            prototypeId: 'liquid-glass-toggle-group-item',
            props: { value: 'underline' },
            children: [
              {
                kind: 'proto',
                prototypeId: 'lucide-underline-icon',
                className: 'inline-flex size-4 shrink-0 pointer-events-none',
                props: { size: 16 },
              },
              { kind: 'box', tag: 'span', className: 'sr-only', children: ['Toggle underline'] },
            ],
          },
        ],
      },
    ],
  },
} satisfies DemoSpec;
