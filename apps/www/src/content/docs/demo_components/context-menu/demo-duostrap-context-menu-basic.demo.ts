import type { DemoSpec } from '@/components/PrototypePreviewer/demo-types';

export default {
  type: 'demo',
  root: {
    kind: 'box',
    className: 'flex min-w-0 items-center justify-center p-4',
    children: [
      {
        kind: 'proto',
        prototypeId: 'duostrap-context-menu-root',
        children: [
          {
            kind: 'proto',
            prototypeId: 'duostrap-context-menu-trigger',
            className:
              'flex h-36 w-72 items-center justify-center rounded border border-dashed border-border bg-secondary text-sm text-foreground',
            children: ['Right click here'],
          },
          {
            kind: 'proto',
            prototypeId: 'duostrap-context-menu-content',
            children: [
              {
                kind: 'proto',
                prototypeId: 'duostrap-context-menu-item',
                props: { value: 'back', textValue: 'Back' },
                children: ['Back'],
              },
              {
                kind: 'proto',
                prototypeId: 'duostrap-context-menu-item',
                props: { value: 'forward', textValue: 'Forward', disabled: true },
                children: ['Forward'],
              },
              {
                kind: 'proto',
                prototypeId: 'duostrap-context-menu-item',
                props: { value: 'reload', textValue: 'Reload' },
                children: ['Reload'],
              },
            ],
          },
        ],
      },
    ],
  },
} satisfies DemoSpec;
