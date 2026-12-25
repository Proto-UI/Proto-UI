import type { DemoSpec } from '@/components/PrototypePreviewer/demo-types';

const demo: DemoSpec = {
  type: 'demo',
  root: {
    kind: 'box',
    className: 'flex min-w-0 items-center justify-center',
    children: [
      {
        kind: 'proto',
        prototypeId: 'liquid-glass-dialog-root',
        ref: 'root',
        props: { a11yLabel: 'Edit profile' },
        children: [
          {
            kind: 'proto',
            prototypeId: 'liquid-glass-dialog-trigger',
            ref: 'trigger',
            children: ['Open Dialog'],
          },
          {
            kind: 'proto',
            prototypeId: 'liquid-glass-dialog-mask',
            ref: 'mask',
            previewTheme: 'portal',
          },
          {
            kind: 'proto',
            prototypeId: 'liquid-glass-dialog-content',
            ref: 'content',
            previewTheme: 'portal',
            children: [
              {
                kind: 'box',
                className: 'grid gap-1.5',
                children: [
                  {
                    kind: 'proto',
                    prototypeId: 'liquid-glass-dialog-title',
                    ref: 'title',
                    children: ['Edit profile'],
                  },
                  {
                    kind: 'proto',
                    prototypeId: 'liquid-glass-dialog-description',
                    ref: 'description',
                    children: ["Make changes to your profile here. Click save when you're done."],
                  },
                ],
              },
              {
                kind: 'box',
                className:
                  'grid rounded-[18px] bg-foreground/10 px-3.5 text-[1.0625rem] leading-[1.375rem]',
                children: [
                  ['Name', 'Pedro Duarte'],
                  ['Username', '@peduarte'],
                ].map(([label, value]) => ({
                  kind: 'box' as const,
                  className: 'flex items-center justify-between gap-4 py-3',
                  children: [
                    { kind: 'box' as const, tag: 'span', children: [label] },
                    {
                      kind: 'box' as const,
                      tag: 'span',
                      className: 'text-muted-foreground',
                      children: [value],
                    },
                  ],
                })),
              },
              {
                kind: 'box',
                className: 'grid grid-cols-2 gap-2',
                children: [
                  {
                    kind: 'proto',
                    prototypeId: 'liquid-glass-dialog-close',
                    ref: 'cancel',
                    props: { prominence: 'regular' },
                    children: ['Cancel'],
                  },
                  {
                    kind: 'proto',
                    prototypeId: 'liquid-glass-dialog-close',
                    ref: 'save',
                    props: { prominence: 'prominent' },
                    children: ['Save'],
                  },
                ],
              },
            ],
          },
        ],
      },
    ],
  },
};

export default demo;
