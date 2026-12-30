import type { DemoSpec } from '@/components/PrototypePreviewer/demo-types';

export default {
  type: 'demo',
  root: {
    kind: 'box',
    className: 'flex min-w-0 w-full items-center justify-center',
    children: [
      {
        kind: 'proto',
        prototypeId: 'liquid-glass-context-menu-root',
        children: [
          {
            kind: 'proto',
            prototypeId: 'liquid-glass-context-menu-trigger',
            className: 'h-36 w-72',
            children: ['Right click here'],
          },
          {
            kind: 'proto',
            prototypeId: 'liquid-glass-context-menu-content',
            children: [
              {
                kind: 'proto',
                prototypeId: 'liquid-glass-context-menu-item',
                props: { value: 'back', textValue: 'Back' },
                children: [
                  'Back',
                  {
                    kind: 'proto',
                    prototypeId: 'liquid-glass-context-menu-shortcut',
                    children: ['⌘['],
                  },
                ],
              },
              {
                kind: 'proto',
                prototypeId: 'liquid-glass-context-menu-item',
                props: { value: 'forward', textValue: 'Forward', disabled: true },
                children: [
                  'Forward',
                  {
                    kind: 'proto',
                    prototypeId: 'liquid-glass-context-menu-shortcut',
                    children: ['⌘]'],
                  },
                ],
              },
              {
                kind: 'proto',
                prototypeId: 'liquid-glass-context-menu-item',
                props: { value: 'reload', textValue: 'Reload' },
                children: [
                  'Reload',
                  {
                    kind: 'proto',
                    prototypeId: 'liquid-glass-context-menu-shortcut',
                    children: ['⌘R'],
                  },
                ],
              },
              { kind: 'proto', prototypeId: 'liquid-glass-context-menu-separator' },
              {
                kind: 'proto',
                prototypeId: 'liquid-glass-context-menu-item',
                props: { value: 'save-page', textValue: 'Save Page' },
                children: ['Save Page...'],
              },
              {
                kind: 'proto',
                prototypeId: 'liquid-glass-context-menu-item',
                props: { value: 'devtools', textValue: 'Developer Tools' },
                children: ['Developer Tools'],
              },
              { kind: 'proto', prototypeId: 'liquid-glass-context-menu-separator' },
              {
                kind: 'proto',
                prototypeId: 'liquid-glass-context-menu-item',
                props: { value: 'delete', textValue: 'Delete', variant: 'destructive' },
                children: [
                  'Delete',
                  {
                    kind: 'proto',
                    prototypeId: 'liquid-glass-context-menu-shortcut',
                    children: ['⌫'],
                  },
                ],
              },
            ],
          },
        ],
      },
    ],
  },
} satisfies DemoSpec;
